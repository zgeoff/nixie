import { expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  buildNixieClient,
  buildRPCLink,
  clientHeaderName,
  readErrorStatus,
} from '@heynixie/contract';
import type {
  ContractClient,
  InputOf,
  NixieClient,
  OperationName,
  WireLiveEvent,
} from '@heynixie/contract';
import { digestFixedToken } from '@heynixie/devices';
import { createTestAuthenticator } from '@heynixie/devices/test-utils';
import type { TestAuthenticator } from '@heynixie/devices/test-utils';
import { createLiveFeeds } from '@heynixie/http-surface';
import type { HTTPTransport } from '@heynixie/http-surface';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import { createORPCClient } from '@orpc/client';
import { toSettledResult } from '@zgeoff/std';
import { waitFor } from '@zgeoff/testing';
import { createFakeClock } from '@zgeoff/testing/clock';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { SCREEN_KIND } from '../start/constants.ts';
import type { NixieHost } from '../start/open-nixie-host.ts';
import { systemIDs } from '../start/system-ids.ts';
import { signInDevice } from '../start/test-utils/sign-in-device.ts';
import { startInlineNixie } from '../start/test-utils/start-inline-nixie.ts';
import { createTestStack } from '../test-utils/create-test-stack.ts';
import { getTestAgent } from '../test-utils/get-test-agent.ts';
import { writeInstalledStore } from '../test-utils/write-installed-store.ts';
import { serveWeb } from './serve-web.ts';

interface TappedAct {
  readonly operation: OperationName;
  readonly input: unknown;
}

async function setupTest() {
  const stack = createTestStack();
  const folder = mkdtempSync(join(tmpdir(), 'nixie-starting-'));

  stack.defer(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const installed = await writeInstalledStore(folder);

  const clock = createFakeClock({ startMs: Date.UTC(2031, 2, 3) });
  const live = createLiveFeeds({ clock, ids: systemIDs, log: () => {} });
  const served: { web: HTTPTransport | null } = { web: null };

  const attach = (nixie: NixieHost) => {
    served.web = serveWeb(nixie, { clock, log: () => {}, live });
  };

  // Whether the network drops the next answer after nixie gave it.
  const network = { losesNext: false };

  // Sends a client's request to the web server with no port between.
  const send = async (input: string, init: RequestInit): Promise<Response> => {
    invariant(served.web !== null, 'no host is attached');

    const isLost = network.losesNext;

    network.losesNext = false;

    const response = await served.web.answerRequest(new Request(input, init));

    if (isLost) {
      throw new TypeError('Failed to fetch');
    }

    return response;
  };

  // A client with that token, or a signed-out one.
  const buildClient = (token: string | null) =>
    buildNixieClient({
      baseURL: 'http://nixie.test',
      fetch: send,
      headers: {
        [clientHeaderName]: 'test-page',
        ...(token === null ? {} : { authorization: `Bearer ${token}` }),
      },
    });

  const signIn = async (nixie: NixieHost, deviceName: string) => {
    const device = await signInDevice(nixie, deviceName);

    return { sessionID: device.sessionID, client: buildClient(device.token) };
  };

  return {
    clock,
    live,
    attach,
    network,

    // Serves the host, and counts the session checks that the server has had an answer to.
    attachCounted: (nixie: NixieHost) => {
      const checks = { answered: 0 };

      attach({
        ...nixie,
        devices: {
          ...nixie.devices,
          sessions: {
            ...nixie.devices.sessions,
            check: async (token, options) => {
              const checked = await nixie.devices.sessions.check(token, options);

              checks.answered += 1;

              return checked;
            },
          },
        },
      });

      return checks;
    },

    signIn,
    buildClient,

    // How many messages of yours every thread holds, so a second thread counts as a second post.
    countPosts: async (client: NixieClient) => {
      const listed = await client.act('conversation.list', {});

      invariant(listed.kind === 'done', `the list ended ${listed.kind}`);

      const counts = await Promise.all(
        listed.value.items.map(async (item) => {
          const read = await client.act('conversation.read-thread', { threadID: item.threadID });

          invariant(read.kind === 'done', `the read ended ${read.kind}`);

          return read.value.messages.filter((message) => message.author.kind === 'user').length;
        }),
      );

      return counts.reduce((total, count) => total + count, 0);
    },

    // Signs a wall screen in, as the code that you made for it does.
    signInScreen: async (nixie: NixieHost) => {
      const device = await signInDevice(nixie, 'hall tablet', SCREEN_KIND);

      const wire = createORPCClient<ContractClient>(
        buildRPCLink({
          baseURL: 'http://nixie.test',
          fetch: send,
          headers: { [clientHeaderName]: 'test-page', authorization: `Bearer ${device.token}` },
        }),
      );

      return {
        client: buildClient(device.token),

        // How nixie answers the screen's call of an operation, whatever its name.
        tryOperation: async (operation: string) => {
          const tried = await toSettledResult(
            wire.operations.act({ operation, input: {}, clientActionID: `try-${operation}` }),
          );

          return tried.status === 'rejected' ? readErrorStatus(tried.reason) : tried.value.kind;
        },
      };
    },

    // Adds a passkey on the browser that the host's code signed in.
    addPasskey: async (client: NixieClient) => {
      const authenticator = await createTestAuthenticator();

      const begun = await client.session.beginPasskey({
        by: { kind: 'sign-in-code' },
        endsOthers: false,
      });

      invariant(begun.kind === 'begun', 'the passkey was refused');

      const response = await authenticator.register(begun.options);

      const added = await client.session.finishPasskey({
        clientActionID: 'add-passkey',
        response: z.json().parse(response),
        label: null,
      });

      invariant(added.kind === 'added', 'the passkey was refused');

      return { authenticator, passkeyID: added.passkeyID };
    },

    // A rule that lets the assistant do more.
    buildWideningRule: (name: string): InputOf<'rules.change'> => ({
      kind: 'write',
      body: { name, ruling: 'allow', effects: ['triggers.write'] },
    }),

    // Taps for one act, as the browser does with the options it asked for.
    tap: async (client: NixieClient, authenticator: TestAuthenticator, act: TappedAct) => {
      const asked = await client.session.askTap({ purpose: { kind: 'act', ...act } });

      invariant(asked.kind === 'asked', 'no passkey can answer');

      const evidence = await authenticator.assert(asked.options);

      return { evidence: z.json().parse(evidence) };
    },

    // Signs a browser in, and holds its live stream open as an idle page does.
    openIdlePage: async (nixie: NixieHost) => {
      const page = await signIn(nixie, 'kitchen tablet');

      const controller = new AbortController();

      const stream = await page.client.follow({ previews: true }, { signal: controller.signal });

      const seen: WireLiveEvent[] = [];

      const reading = toSettledResult(
        (async () => {
          for await (const event of stream) {
            seen.push(event);
          }
        })(),
      );

      stack.defer(async () => {
        controller.abort();

        await reading;
      });

      await waitFor(() => {
        expect(seen).toHaveLength(1);
      });

      const [opened] = seen;

      invariant(opened?.kind === 'opened', 'the feed did not open');

      return { ...page, feedID: opened.feedID, reading };
    },

    // Signs a browser in with a passkey and a lock after one idle minute, and has its page say that it
    // is on screen. Its feed stays open until leave.
    openShownPage: async (nixie: NixieHost) => {
      const device = await signInDevice(nixie, 'kitchen tablet');

      const client = createORPCClient<ContractClient>(
        buildRPCLink({
          baseURL: 'http://nixie.test',
          fetch: send,
          headers: {
            [clientHeaderName]: 'test-page',
            authorization: `Bearer ${device.token}`,
          },
        }),
      );

      const authenticator = await createTestAuthenticator();

      const begun = await client.session.beginPasskey({
        by: { kind: 'sign-in-code' },
        endsOthers: false,
      });

      invariant(begun.kind === 'begun', 'the passkey was refused');

      const response = await authenticator.register(begun.options);

      await client.session.finishPasskey({
        clientActionID: 'add-passkey',
        response: z.json().parse(response),
        label: null,
      });

      const act = { operation: 'devices.set-auto-lock', input: { afterMinutes: 1 } };

      const asked = await client.session.askTap({ purpose: { kind: 'act', ...act } });

      invariant(asked.kind === 'asked', 'no passkey can answer');

      const evidence = await authenticator.assert(asked.options);

      const set = await client.operations.act({
        ...act,
        clientActionID: 'set-auto-lock',
        tap: { evidence: z.json().parse(evidence) },
      });

      invariant(set.kind === 'done', `the setting ended ${set.kind}`);

      const controller = new AbortController();

      const stream = await client.live.follow({}, { signal: controller.signal });

      const events = stream[Symbol.asyncIterator]();

      const leave = async () => {
        controller.abort();

        await toSettledResult(events.next());
      };

      stack.defer(leave);

      const opened = await events.next();

      invariant(opened.done !== true && opened.value.kind === 'opened', 'the feed did not open');

      await client.live.show({ feedID: opened.value.feedID, threadID: 'thread-1' });

      return { client, leave };
    },

    // Starts nixie on the test's installed store, as a start does once every service is ready.
    startHost: async () => {
      const started = await startInlineNixie(
        { ...installed, homeZone: 'UTC' },
        {
          clock,
          ids: systemIDs,
          log: throwHookFailure,
          origin: 'https://nixie.example',
          readerTokenDigests: [digestFixedToken('dashboard-token')],
        },
      );

      invariant(started.kind === 'started', 'the host did not start');

      stack.defer(async () => {
        await started.nixie.stop({ graceMs: 0 });
      });

      return started.nixie;
    },

    // nixie makes the key of its notifications after the start, which writes to the log.
    readStartedHeadSeq: async (nixie: NixieHost) => {
      await waitFor(async () => {
        const read = await nixie.you.act('notifications.read', {});

        expect(read).toMatchObject({ kind: 'done', value: { publicKey: expect.any(String) } });
      });

      return nixie.host.readHeadSeq();
    },
  };
}

test('it adds nothing to the log while a page sits idle for 10 minutes of session checks', async () => {
  const ctx = await setupTest();
  const nixie = await ctx.startHost();

  const checks = ctx.attachCounted(nixie);

  await ctx.openIdlePage(nixie);

  const headSeq = await nixie.host.readHeadSeq();

  const first = checks.answered;

  for (const step of Array.from({ length: 20 }, (_, index) => index + 1)) {
    ctx.clock.advance(30_000);

    await waitFor(() => {
      // Wakes a stream that went to sleep only after the clock had moved past its next check.
      ctx.clock.advance(0);

      expect(checks.answered).toBe(first + step);
    });
  }

  const headSeqAfter = await nixie.host.readHeadSeq();

  expect(headSeqAfter).toBe(headSeq);
});

test("it answers each signed-in browser on its own session's capability", async () => {
  const ctx = await setupTest();
  const nixie = await ctx.startHost();

  const actingAs: string[] = [];

  ctx.attach({
    ...nixie,
    listOffered: (caller) => {
      const name = caller.kind === 'session' ? caller.sessionID : caller.kind;

      actingAs.push(name);

      return nixie.listOffered(caller);
    },
  });

  const phone = await ctx.signIn(nixie, 'phone');
  const laptop = await ctx.signIn(nixie, 'laptop');

  await phone.client.list({});
  await laptop.client.list({});

  expect(actingAs).toStrictEqual([phone.sessionID, laptop.sessionID]);
});

test('it lets a wall screen run its own four operations and no other', async () => {
  const ctx = await setupTest();
  const nixie = await ctx.startHost();

  ctx.attach(nixie);

  const screen = await ctx.signInScreen(nixie);
  const phone = await ctx.signIn(nixie, 'phone');
  const own = await screen.client.list({});
  const yours = await phone.client.list({});

  const ownNames = own.operations.map((listed) => listed.operation).toSorted();

  const others = yours.operations
    .map((listed) => listed.operation)
    .filter((name) => !ownNames.includes(name));

  const answers = await Promise.all(others.map((operation) => screen.tryOperation(operation)));

  expect({ ownNames, others: others.length > 50, answers: [...new Set(answers)] }).toStrictEqual({
    ownNames: ['devices.sign-out', 'screens.switch', 'screens.tap', 'screens.view'],
    others: true,
    answers: ['unreachable'],
  });
});

test('it opens no live feed for a wall screen', async () => {
  const ctx = await setupTest();
  const nixie = await ctx.startHost();

  ctx.attach(nixie);

  const screen = await ctx.signInScreen(nixie);
  const stream = await screen.client.follow({});
  const opened = await toSettledResult(stream[Symbol.asyncIterator]().next());

  invariant(opened.status === 'rejected', 'the feed opened');

  expect(readErrorStatus(opened.reason)).toBe(403);
});

test('it acts once for a press that a page sends twice at once, and answers both with its result', async () => {
  const ctx = await setupTest();
  const nixie = await ctx.startHost();

  ctx.attach(nixie);

  const phone = await ctx.signIn(nixie, 'phone');

  const press = () =>
    phone.client.act(
      'conversation.create-thread',
      { message: 'Water the ferns.' },
      { clientActionID: 'press-1' },
    );

  const [first, second] = await Promise.all([press(), press()]);
  const posted = await ctx.countPosts(phone.client);

  expect({
    isSame: Bun.deepEquals(first, second),
    posted,
  }).toStrictEqual({
    isSame: true,
    posted: 1,
  });
});

test('it posts once when the answer was lost, nixie restarted and the page sent the press again', async () => {
  const ctx = await setupTest();
  const nixie = await ctx.startHost();

  ctx.attach(nixie);

  const phone = await ctx.signIn(nixie, 'phone');

  const press = () =>
    phone.client.act(
      'conversation.create-thread',
      { message: 'Water the ferns.' },
      { clientActionID: 'press-1' },
    );

  ctx.network.losesNext = true;

  const lost = await toSettledResult(press());

  await nixie.stop({ graceMs: 0 });

  const restarted = await ctx.startHost();

  ctx.attach(restarted);

  const again = await press();
  const posted = await ctx.countPosts(phone.client);

  expect({
    lost: lost.status,
    again: again.kind,
    posted,
  }).toStrictEqual({
    lost: 'rejected',
    again: 'done',
    posted: 1,
  });
});

test('it refuses a client action ID that came before for another input with CLIENT_ACTION_ID_REUSED and 409', async () => {
  const ctx = await setupTest();
  const nixie = await ctx.startHost();

  ctx.attach(nixie);

  const phone = await ctx.signIn(nixie, 'phone');

  const press = { clientActionID: 'press-1' };

  await phone.client.act('conversation.create-thread', { message: 'Water the ferns.' }, press);

  const reused = await toSettledResult(
    phone.client.act('conversation.create-thread', { message: 'Water the moss.' }, press),
  );

  invariant(reused.status === 'rejected', 'the second press is refused');

  expect({ reason: reused.reason, status: readErrorStatus(reused.reason) }).toStrictEqual({
    reason: expect.objectContaining({ code: 'CLIENT_ACTION_ID_REUSED' }),
    status: 409,
  });
});

test('it takes one client action ID from two sessions as two presses', async () => {
  const ctx = await setupTest();
  const nixie = await ctx.startHost();

  ctx.attach(nixie);

  const phone = await ctx.signIn(nixie, 'phone');
  const laptop = await ctx.signIn(nixie, 'laptop');

  const press = { clientActionID: 'press-1' };

  await phone.client.act('conversation.create-thread', { message: 'Water the ferns.' }, press);

  const found = await laptop.client.find('conversation.create-thread', 'press-1');

  await laptop.client.act('conversation.create-thread', { message: 'Water the moss.' }, press);

  const posted = await ctx.countPosts(phone.client);

  expect({
    found,
    posted,
  }).toStrictEqual({ found: null, posted: 2 });
});

test('it finds what a press became, also after nixie restarted', async () => {
  const ctx = await setupTest();
  const nixie = await ctx.startHost();

  ctx.attach(nixie);

  const phone = await ctx.signIn(nixie, 'phone');

  const posted = await phone.client.act(
    'conversation.create-thread',
    { message: 'Water the ferns.' },
    { clientActionID: 'press-1' },
  );

  await nixie.stop({ graceMs: 0 });

  const restarted = await ctx.startHost();

  ctx.attach(restarted);

  const found = await phone.client.find('conversation.create-thread', 'press-1');

  invariant(posted.kind === 'done', `the post ended ${posted.kind}`);

  expect(found).toStrictEqual(posted);
});

test('it finds nothing for a press that never reached nixie, and posts nothing by looking', async () => {
  const ctx = await setupTest();
  const nixie = await ctx.startHost();

  ctx.attach(nixie);

  const phone = await ctx.signIn(nixie, 'phone');
  const found = await phone.client.find('conversation.create-thread', 'press-1');
  const posted = await ctx.countPosts(phone.client);

  expect({
    found,
    posted,
  }).toStrictEqual({ found: null, posted: 0 });
});

test('it refuses a client action ID for an operation that names its own repeats, and issues no code', async () => {
  const ctx = await setupTest();
  const nixie = await ctx.startHost();

  ctx.attach(nixie);

  const phone = await ctx.signIn(nixie, 'phone');

  const issued = await phone.client.act(
    'devices.issue-code',
    { clientActionID: 'code-1' },
    { clientActionID: 'press-1' },
  );

  expect(issued).toStrictEqual({
    kind: 'invalid',
    issues: [{ path: ['clientActionID'], message: expect.any(String) }],
  });
});

test('it keeps the posting receipt after the delivered message is forgotten', async () => {
  const ctx = await setupTest();
  const nixie = await ctx.startHost();

  ctx.attach(nixie);

  const phone = await ctx.signIn(nixie, 'phone');

  const posted = await phone.client.act(
    'conversation.create-thread',
    { message: 'Water the ferns.' },
    { clientActionID: 'press-1' },
  );

  invariant(posted.kind === 'done', `the post ended ${posted.kind}`);

  const forgotten = await phone.client.act('conversation.forget', {
    messageID: posted.value.messageID,
  });

  const found = await phone.client.find('conversation.create-thread', 'press-1');

  expect({ forgotten: forgotten.kind, found }).toStrictEqual({
    forgotten: 'done',
    found: expect.objectContaining({ kind: 'done', actionID: posted.actionID }),
  });
});

test('it ends the open page of a session that another device revokes, with no wait for its next check', async () => {
  const ctx = await setupTest();
  const nixie = await ctx.startHost();

  ctx.attach(nixie);

  const laptop = await ctx.signIn(nixie, 'laptop');
  const page = await ctx.openIdlePage(nixie);

  await laptop.client.act('devices.revoke', { sessionID: page.sessionID });

  const ended = await page.reading;

  expect(ended).toMatchObject({ status: 'rejected', reason: { code: 'UNAUTHORIZED' } });
});

test('it posts nothing for a browser signed out before its message commits, and answers 401', async () => {
  const ctx = await setupTest();
  const nixie = await ctx.startHost();
  const phone = await ctx.signIn(nixie, 'phone');

  // Signs the phone out after its request was let in, before its action begins.
  ctx.attach({
    ...nixie,
    openCapability: (caller) => {
      const capability = nixie.openCapability(caller);

      return {
        ...capability,
        actByName: async (name, input, options) => {
          await nixie.you.act('devices.revoke', { sessionID: phone.sessionID });

          return capability.actByName(name, input, options);
        },
      };
    },
  });

  const refused = await toSettledResult(
    phone.client.act('conversation.create-thread', { message: 'Water the ferns.' }),
  );

  const listed = await nixie.you.act('conversation.list', {});

  invariant(refused.status === 'rejected', 'the post is refused');

  expect({ status: readErrorStatus(refused.reason), listed }).toMatchObject({
    status: 401,
    listed: { kind: 'done', value: { items: [] } },
  });
});

test('it lets a reader token list the threads, and lists nothing else', async () => {
  const ctx = await setupTest();
  const nixie = await ctx.startHost();

  ctx.attach(nixie);

  const phone = await ctx.signIn(nixie, 'phone');

  await phone.client.act('conversation.create-thread', { message: 'Water the ferns.' });

  const reader = ctx.buildClient('dashboard-token');

  const listed = await reader.list({});
  const read = await reader.act('conversation.list', {});

  expect({
    operations: listed.operations.map((listing) => listing.operation).toSorted(),
    read,
  }).toMatchObject({
    operations: ['conversation.list'],
    read: { kind: 'done', value: { items: [{ subject: 'Water the ferns.' }] } },
  });
});

test('it runs no other operation for a reader token, and notes no refusal of it', async () => {
  const ctx = await setupTest();
  const nixie = await ctx.startHost();

  ctx.attach(nixie);

  const headSeq = await ctx.readStartedHeadSeq(nixie);

  const posted = await ctx
    .buildClient('dashboard-token')
    .act('conversation.create-thread', { message: 'Water the ferns.' });

  const headSeqAfter = await nixie.host.readHeadSeq();

  expect({ posted, headSeqAfter }).toStrictEqual({
    posted: { kind: 'unreachable', operation: 'conversation.create-thread' },
    headSeqAfter: headSeq,
  });
});

test('it reads your locks for your own open browser alone, and refuses a locked, a signed-out and a read-only one', async () => {
  const ctx = await setupTest();
  const nixie = await ctx.startHost();

  ctx.attach(nixie);

  const phone = await ctx.signIn(nixie, 'phone');
  const laptop = await ctx.signIn(nixie, 'laptop');

  await ctx.addPasskey(phone.client);

  const open = await phone.client.act('vault.read-lock', {});

  await phone.client.act('devices.lock', {});
  await laptop.client.session.signOut({});

  const locked = await toSettledResult(phone.client.act('vault.read-lock', {}));
  const signedOut = await toSettledResult(laptop.client.act('vault.read-lock', {}));
  const stranger = await toSettledResult(ctx.buildClient(null).act('vault.read-lock', {}));
  const reader = await ctx.buildClient('dashboard-token').act('vault.read-lock', {});

  expect({ open, locked, signedOut, stranger, reader }).toMatchObject({
    open: { kind: 'done', value: { lock: null } },
    locked: { status: 'rejected', reason: { code: 'SESSION_LOCKED' } },
    signedOut: { status: 'rejected', reason: { code: 'UNAUTHORIZED' } },
    stranger: { status: 'rejected', reason: { code: 'UNAUTHORIZED' } },
    reader: { kind: 'unreachable', operation: 'vault.read-lock' },
  });
});

test("it leaves a reader's reads out of activity", async () => {
  const ctx = await setupTest();
  const nixie = await ctx.startHost();

  ctx.attach(nixie);

  await ctx.buildClient('dashboard-token').act('conversation.list', {});

  const activity = await nixie.you.act('kernel.activity', {});

  invariant(activity.kind === 'done', `the read ended ${activity.kind}`);

  expect(
    activity.value.records.filter((record) => record.actorID === nixie.actors.reader.id),
  ).toStrictEqual([]);
});

test('it adds nothing to the log for a code nixie never made', async () => {
  const ctx = await setupTest();
  const nixie = await ctx.startHost();

  ctx.attach(nixie);

  const headSeq = await ctx.readStartedHeadSeq(nixie);

  const refused = await toSettledResult(
    ctx.buildClient(null).session.enrol({
      clientActionID: 'enrol-1',
      code: 'WXYZ-2345',
      deviceName: 'Phone',
      tokenDelivery: 'bearer',
    }),
  );

  const headSeqAfter = await nixie.host.readHeadSeq();

  invariant(refused.status === 'rejected', 'the sign-in is refused');

  expect({ reason: refused.reason, headSeqAfter }).toStrictEqual({
    reason: expect.objectContaining({ code: 'ENROLMENT_CODE_INVALID' }),
    headSeqAfter: headSeq,
  });
});

test('it runs a press refused for a tap once, under the same ID, when it comes with one', async () => {
  const ctx = await setupTest();
  const nixie = await ctx.startHost();

  ctx.attach(nixie);

  const laptop = await ctx.signIn(nixie, 'laptop');
  const passkey = await ctx.addPasskey(laptop.client);

  const press = { clientActionID: 'press-1' };

  const input: InputOf<'rules.change'> = {
    kind: 'write',
    body: { name: 'ferns', ruling: 'allow', effects: ['triggers.write'] },
  };

  const first = await laptop.client.act('rules.change', input, press);

  const tap = await ctx.tap(laptop.client, passkey.authenticator, {
    operation: 'rules.change',
    input,
  });

  const tapped = await laptop.client.act('rules.change', input, { ...press, tap });
  const repeated = await laptop.client.act('rules.change', input, { ...press, tap });
  const listed = await laptop.client.act('rules.list', {});

  invariant(listed.kind === 'done', `the list ended ${listed.kind}`);

  const written = listed.value.filter((rule) => rule.body?.name === 'ferns');

  expect({
    first,
    tapped,
    repeated,
    versions: written.map((rule) => rule.version),
  }).toStrictEqual({
    first: { kind: 'needs-tap', level: 'recent', hasPasskey: true },
    tapped: { kind: 'done', actionID: expect.any(String), value: expect.anything() },
    repeated: tapped,
    versions: [1],
  });
});

test('it takes one tap for ten minutes of widening, in the browser that tapped alone', async () => {
  const ctx = await setupTest();
  const nixie = await ctx.startHost();

  ctx.attach(nixie);

  const laptop = await ctx.signIn(nixie, 'laptop');
  const phone = await ctx.signIn(nixie, 'phone');
  const passkey = await ctx.addPasskey(laptop.client);

  const input = ctx.buildWideningRule('ferns');

  const tap = await ctx.tap(laptop.client, passkey.authenticator, {
    operation: 'rules.change',
    input,
  });

  await laptop.client.act('rules.change', input, { tap });

  ctx.clock.advance(9 * 60_000);

  const soon = await laptop.client.act('rules.change', ctx.buildWideningRule('moss'));
  const elsewhere = await phone.client.act('rules.change', ctx.buildWideningRule('peas'));

  ctx.clock.advance(60_001);

  const late = await laptop.client.act('rules.change', ctx.buildWideningRule('beans'));

  expect({ soon: soon.kind, elsewhere: elsewhere.kind, late: late.kind }).toStrictEqual({
    soon: 'done',
    elsewhere: 'needs-tap',
    late: 'needs-tap',
  });
});

test('it forgets a deny only with the tap that retiring it takes', async () => {
  const ctx = await setupTest();
  const nixie = await ctx.startHost();

  ctx.attach(nixie);

  const laptop = await ctx.signIn(nixie, 'laptop');
  const passkey = await ctx.addPasskey(laptop.client);

  await laptop.client.act('rules.change', {
    kind: 'write',
    body: { name: 'no ferns', ruling: 'deny', effects: ['triggers.write'] },
  });

  const listed = await laptop.client.act('rules.list', {});

  invariant(listed.kind === 'done', `the list ended ${listed.kind}`);

  const deny = listed.value.find((rule) => rule.body?.name === 'no ferns');

  invariant(deny !== undefined, 'the deny is in force');

  const input: InputOf<'kernel.forget'> = { subject: { type: 'rules.rule', id: deny.item } };
  const press = { clientActionID: 'press-1' };

  const untapped = await laptop.client.act('kernel.forget', input, press);

  const tap = await ctx.tap(laptop.client, passkey.authenticator, {
    operation: 'kernel.forget',
    input,
  });

  const tapped = await laptop.client.act('kernel.forget', input, { ...press, tap });

  expect({ untapped, tapped: tapped.kind }).toStrictEqual({
    untapped: { kind: 'needs-tap', level: 'recent', hasPasskey: true },
    tapped: 'done',
  });
});

test('it approves a card with a tap, and opens no window for a card that had changed', async () => {
  const ctx = await setupTest();
  const nixie = await ctx.startHost();

  ctx.attach(nixie);

  const laptop = await ctx.signIn(nixie, 'laptop');
  const passkey = await ctx.addPasskey(laptop.client);

  const asked = await nixie.host
    .capability(getTestAgent(nixie), ['rules.change'])
    .act('rules.change', {
      kind: 'write',
      body: { name: 'ferns', ruling: 'allow', effects: ['triggers.write'] },
    });

  invariant(asked.kind === 'asked', `the proposal ended ${asked.kind}`);

  const approve = async (seenDescriptionVersion: string) => {
    const input: InputOf<'kernel.answer'> = {
      questionID: asked.questionID,
      choice: 'approve',
      seenDescriptionVersion,
    };

    const untapped = await laptop.client.act('kernel.answer', input);

    const tap = await ctx.tap(laptop.client, passkey.authenticator, {
      operation: 'kernel.answer',
      input,
    });

    return { untapped, tapped: await laptop.client.act('kernel.answer', input, { tap }) };
  };

  const stale = await approve('0');

  const widened = await laptop.client.act('rules.change', {
    kind: 'write',
    body: { name: 'moss', ruling: 'allow', effects: ['triggers.write'] },
  });

  const questions = await laptop.client.act('kernel.questions', { state: 'open' });

  invariant(questions.kind === 'done', `the questions read ended ${questions.kind}`);

  const description = questions.value[0]?.description;

  invariant(description?.kind === 'drawn', 'one open question has its description');

  const approved = await approve(description.version);

  expect({ stale: stale.tapped, widened: widened.kind, approved }).toMatchObject({
    stale: { kind: 'done', value: { kind: 'stale' } },
    widened: 'needs-tap',
    approved: {
      untapped: { kind: 'needs-tap', level: 'recent' },
      tapped: { kind: 'done', value: { kind: 'answered', result: { kind: 'done' } } },
    },
  });
});

type Ctx = Awaited<ReturnType<typeof setupTest>>;

type ShownPage = Awaited<ReturnType<Ctx['openShownPage']>>;

test.each([
  {
    title: 'by hand',
    lock: async (_ctx: Ctx, page: ShownPage) => {
      await page.client.operations.act({ operation: 'devices.lock', input: {} });
    },
  },
  {
    title: 'by itself',
    lock: (ctx: Ctx) => {
      ctx.clock.advance(60_000);

      return Promise.resolve();
    },
  },
])(
  'it counts you as gone once your browser is locked $title, also when its feed closed first',
  async (row) => {
    const ctx = await setupTest();
    const nixie = await ctx.startHost();

    ctx.attach(nixie);

    const page = await ctx.openShownPage(nixie);

    await page.leave();

    // the server has dropped the feed once nobody watches its thread
    await waitFor(() => {
      expect(ctx.live.watchers.read('thread-1')).toBe(0);
    });

    const shownAtMs = ctx.live.readLastShownAtMs();

    await row.lock(ctx, page);

    // before any other request, because nobody asks for an idle lock
    const lastShownAtMs = ctx.live.readLastShownAtMs();

    const current = await page.client.session.current({});

    expect({
      shownAtMs,
      isLocked: current.lock.isLocked,
      lastShownAtMs,
    }).toStrictEqual({ shownAtMs: Date.UTC(2031, 2, 3), isLocked: true, lastShownAtMs: null });
  },
);

test('it counts you as gone once your browser signs out, also when its feed closed first', async () => {
  const ctx = await setupTest();
  const nixie = await ctx.startHost();

  ctx.attach(nixie);

  const page = await ctx.openShownPage(nixie);

  await page.leave();

  const shownAtMs = ctx.live.readLastShownAtMs();

  await page.client.session.signOut({});

  expect({ shownAtMs, lastShownAtMs: ctx.live.readLastShownAtMs() }).toStrictEqual({
    shownAtMs: Date.UTC(2031, 2, 3),
    lastShownAtMs: null,
  });
});

test('it records no use of the session of a page that only stays on screen', async () => {
  const ctx = await setupTest();
  const nixie = await ctx.startHost();

  ctx.attach(nixie);

  const page = await ctx.openIdlePage(nixie);

  // a use is recorded at most once an hour
  ctx.clock.advance(2 * 60 * 60 * 1000);

  await page.client.show({ feedID: page.feedID, threadID: 'thread-1' });

  const listed = await nixie.you.act('devices.list', {});

  invariant(listed.kind === 'done', `the list ended ${listed.kind}`);

  expect({
    lastShownAtMs: ctx.live.readLastShownAtMs(),
    lastUsedAtMs: listed.value.find((device) => device.sessionID === page.sessionID)?.lastUsedAtMs,
  }).toStrictEqual({
    lastShownAtMs: Date.UTC(2031, 2, 3, 2),
    lastUsedAtMs: Date.UTC(2031, 2, 3),
  });
});
