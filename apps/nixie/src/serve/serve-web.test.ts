import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildNixieClient, clientHeaderName, readErrorStatus } from '@heynixie/contract';
import { digestFixedToken } from '@heynixie/devices';
import { createLiveFeeds } from '@heynixie/http-surface';
import type { HTTPTransport } from '@heynixie/http-surface';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import { toSettledResult } from '@zgeoff/std';
import { waitFor } from '@zgeoff/testing';
import { createFakeClock } from '@zgeoff/testing/clock';
import invariant from 'tiny-invariant';
import type { NixieHost } from '../start/open-nixie-host.ts';
import { startNixieHost } from '../start/start-nixie-host.ts';
import { systemIDs } from '../start/system-ids.ts';
import { signInDevice } from '../start/test-utils/sign-in-device.ts';
import { writeInstalledStore } from '../test-utils/write-installed-store.ts';
import { serveWeb } from './serve-web.ts';

async function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-starting-'));

  onTestFinished(() => {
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
    attach,
    network,

    // Serves the host, and counts the session checks that the server has had an answer to.
    attachCounted: (nixie: NixieHost) => {
      const checks = { answered: 0 };

      attach({
        ...nixie,
        signedIn: {
          ...nixie.signedIn,
          sessions: {
            ...nixie.signedIn.sessions,
            check: async (token, options) => {
              const checked = await nixie.signedIn.sessions.check(token, options);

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

    // Signs a browser in, and holds its live stream open as an idle page does.
    openIdlePage: async (nixie: NixieHost) => {
      const page = await signIn(nixie, 'kitchen tablet');

      const controller = new AbortController();

      const stream = await page.client.follow({ previews: true }, { signal: controller.signal });

      const seen: unknown[] = [];

      const reading = toSettledResult(
        (async () => {
          for await (const event of stream) {
            seen.push(event);
          }
        })(),
      );

      onTestFinished(async () => {
        controller.abort();

        await reading;
      });

      await waitFor(() => {
        expect(seen).toHaveLength(1);
      });

      return { sessionID: page.sessionID, reading };
    },

    // Starts nixie on the test's installed store, as a start does once every service is ready.
    startHost: async () => {
      const started = await startNixieHost(
        { ...installed, zone: 'UTC' },
        {
          clock,
          ids: systemIDs,
          log: throwHookFailure,
          readerTokenDigests: [digestFixedToken('dashboard-token')],
        },
      );

      invariant(started.kind === 'started', 'the host did not start');
      onTestFinished(() => started.nixie.stop({ graceMs: 0 }));

      return started.nixie;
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
    openCapability: (caller) => {
      const name = caller.kind === 'session' ? caller.sessionID : caller.kind;

      actingAs.push(name);

      return nixie.openCapability(caller);
    },
  });

  const phone = await ctx.signIn(nixie, 'phone');
  const laptop = await ctx.signIn(nixie, 'laptop');

  await phone.client.list({});
  await laptop.client.list({});

  expect(actingAs).toStrictEqual([phone.sessionID, laptop.sessionID]);
});

test('it acts once for a press that a page sends twice at once, and answers both with its result', async () => {
  const ctx = await setupTest();
  const nixie = await ctx.startHost();

  ctx.attach(nixie);

  const phone = await ctx.signIn(nixie, 'phone');

  const press = () =>
    phone.client.act(
      'conversation.post',
      { text: 'Water the ferns.' },
      { clientActionID: 'press-1' },
    );

  const [first, second] = await Promise.all([press(), press()]);
  const read = await phone.client.act('conversation.read', {});

  invariant(read.kind === 'done', `the read ended ${read.kind}`);

  expect({ isSame: Bun.deepEquals(first, second), posted: read.value.length }).toStrictEqual({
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
      'conversation.post',
      { text: 'Water the ferns.' },
      { clientActionID: 'press-1' },
    );

  ctx.network.losesNext = true;

  const lost = await toSettledResult(press());

  await nixie.stop({ graceMs: 0 });

  const restarted = await ctx.startHost();

  ctx.attach(restarted);

  const again = await press();
  const read = await phone.client.act('conversation.read', {});

  invariant(read.kind === 'done', `the read ended ${read.kind}`);

  expect({ lost: lost.status, again: again.kind, posted: read.value.length }).toStrictEqual({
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

  await phone.client.act('conversation.post', { text: 'Water the ferns.' }, press);

  const reused = await toSettledResult(
    phone.client.act('conversation.post', { text: 'Water the moss.' }, press),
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

  await phone.client.act('conversation.post', { text: 'Water the ferns.' }, press);

  const found = await laptop.client.find('conversation.post', 'press-1');

  await laptop.client.act('conversation.post', { text: 'Water the moss.' }, press);

  const read = await phone.client.act('conversation.read', {});

  invariant(read.kind === 'done', `the read ended ${read.kind}`);

  expect({ found, posted: read.value.length }).toStrictEqual({ found: null, posted: 2 });
});

test('it finds what a press became, also after nixie restarted', async () => {
  const ctx = await setupTest();
  const nixie = await ctx.startHost();

  ctx.attach(nixie);

  const phone = await ctx.signIn(nixie, 'phone');

  const posted = await phone.client.act(
    'conversation.post',
    { text: 'Water the ferns.' },
    { clientActionID: 'press-1' },
  );

  await nixie.stop({ graceMs: 0 });

  const restarted = await ctx.startHost();

  ctx.attach(restarted);

  const found = await phone.client.find('conversation.post', 'press-1');

  expect(found).toStrictEqual(posted);
});

test('it finds nothing for a press that never reached nixie, and posts nothing by looking', async () => {
  const ctx = await setupTest();
  const nixie = await ctx.startHost();

  ctx.attach(nixie);

  const phone = await ctx.signIn(nixie, 'phone');
  const found = await phone.client.find('conversation.post', 'press-1');
  const read = await phone.client.act('conversation.read', {});

  invariant(read.kind === 'done', `the read ended ${read.kind}`);

  expect({ found, posted: read.value.length }).toStrictEqual({ found: null, posted: 0 });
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

test('it answers for a press whose message was forgotten since in the words the web client drops it on', async () => {
  const ctx = await setupTest();
  const nixie = await ctx.startHost();

  ctx.attach(nixie);

  const phone = await ctx.signIn(nixie, 'phone');

  const posted = await phone.client.act(
    'conversation.post',
    { text: 'Water the ferns.' },
    { clientActionID: 'press-1' },
  );

  invariant(posted.kind === 'done', `the post ended ${posted.kind}`);

  const forgotten = await phone.client.act('conversation.forget', {
    messageID: posted.value.messageID,
  });

  const found = await phone.client.find('conversation.post', 'press-1');

  expect({ forgotten: forgotten.kind, found }).toStrictEqual({
    forgotten: 'done',
    found: {
      kind: 'failed',
      actionID: posted.actionID,
      reason: 'the record of this action was forgotten',
    },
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
    phone.client.act('conversation.post', { text: 'Water the ferns.' }),
  );

  const read = await nixie.you.act('conversation.read', {});

  invariant(refused.status === 'rejected', 'the post is refused');

  expect({ status: readErrorStatus(refused.reason), read }).toMatchObject({
    status: 401,
    read: { kind: 'done', value: [] },
  });
});

test('it lets a reader token read the conversation and the tasks, and lists nothing else', async () => {
  const ctx = await setupTest();
  const nixie = await ctx.startHost();

  ctx.attach(nixie);

  const phone = await ctx.signIn(nixie, 'phone');

  await phone.client.act('conversation.post', { text: 'Water the ferns.' });

  const reader = ctx.buildClient('dashboard-token');

  const listed = await reader.list({});
  const read = await reader.act('conversation.read', {});
  const tasks = await reader.act('tasks.list', {});

  expect({
    operations: listed.operations.map((listing) => listing.operation).toSorted(),
    read,
    tasks,
  }).toMatchObject({
    operations: ['conversation.read', 'tasks.list'],
    read: { kind: 'done', value: [{ text: 'Water the ferns.' }] },
    tasks: { kind: 'done', value: { tasks: [] } },
  });
});

test('it runs no other operation for a reader token, and notes no refusal of it', async () => {
  const ctx = await setupTest();
  const nixie = await ctx.startHost();

  ctx.attach(nixie);

  const headSeq = await nixie.host.readHeadSeq();

  const posted = await ctx
    .buildClient('dashboard-token')
    .act('conversation.post', { text: 'Water the ferns.' });

  const headSeqAfter = await nixie.host.readHeadSeq();

  expect({ posted, headSeqAfter }).toStrictEqual({
    posted: { kind: 'unreachable', operation: 'conversation.post' },
    headSeqAfter: headSeq,
  });
});

test("it leaves a reader's reads out of activity", async () => {
  const ctx = await setupTest();
  const nixie = await ctx.startHost();

  ctx.attach(nixie);

  await ctx.buildClient('dashboard-token').act('conversation.read', {});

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

  const headSeq = await nixie.host.readHeadSeq();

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
