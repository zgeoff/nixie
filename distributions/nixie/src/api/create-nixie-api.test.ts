import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ContractClient, LinkFetch } from '@heynixie/contract';
import { buildRPCLink, clientHeaderName, readErrorStatus } from '@heynixie/contract';
import type { Policy } from '@heynixie/core';
import { manualClock } from '@heynixie/core/test-utils';
import { createORPCClient } from '@orpc/client';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { nixieGrants, nixieHostGrant } from '../build-nixie-features.ts';
import type { NixieOperations } from '../build-nixie-features.ts';
import { installNixie } from '../install-nixie.ts';
import { buildNixiePolicy } from '../rules/build-nixie-policy.ts';
import { startNixie } from '../start-nixie.ts';
import { createNixieAPI } from './create-nixie-api.ts';

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-api-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const config = { dataPath: join(folder, 'nixie.db'), rootKeyPath: join(folder, 'root.key') };

  writeFileSync(config.rootKeyPath, crypto.getRandomValues(new Uint8Array(32)));

  const installed = installNixie(config);

  invariant(installed.kind === 'installed', 'the install was refused');

  const clock = manualClock(Date.UTC(2031, 2, 4, 9, 0, 0));

  // The test device's session, enrolled on the first start from an operator code and kept
  // across restarts. Nothing listens on a network.
  const session = { token: '' };

  // Starts the standard distribution and its API, and a client that sends each request to the
  // handler with no socket. Every stream a test opens ends before the host stops.
  const startHost = async (policy?: Policy<NixieOperations>) => {
    const running = await startNixie(
      { ...config, rules: [{ id: 'allow-every-call', outcome: 'allow', hasCondition: false }] },
      { clock, ...(policy ? { policy } : {}) },
    );

    invariant(running.kind === 'running', 'the host did not start');

    const api = createNixieAPI(running, { pollMs: 20 });
    const streams: AbortController[] = [];

    // The Set-Cookie header of every response the handler gave, or null where it set none.
    const setCookies: (string | null)[] = [];

    const answerRequest: LinkFetch = async (url, init) => {
      const response = await api.answerRequest(new Request(url, init));

      setCookies.push(response.headers.get('set-cookie'));

      return response;
    };

    const openClient = (headers: Record<string, string>) =>
      createORPCClient<ContractClient>(
        buildRPCLink({
          baseURL: 'http://nixie.test',
          headers: { [clientHeaderName]: 'test', ...headers },
          fetch: answerRequest,
        }),
      );

    const owner = running.actors().find((actor) => actor.role === 'owner');

    invariant(owner, 'no owner actor');

    if (session.token === '') {
      const issued = await running.hostClient().call('devices.issue-operator-code', {});

      invariant(issued.kind === 'done', 'the operator code was refused');

      const enrolled = await openClient({}).sessions.enrol({
        clientActionID: crypto.randomUUID(),
        code: issued.value.code,
        deviceName: 'Test laptop',
        tokenDelivery: 'bearer',
      });

      session.token = enrolled.token ?? '';
    }

    onTestFinished(async () => {
      for (const stream of streams) {
        stream.abort();
      }

      await running.stop();
    });

    const client = openClient({ authorization: `Bearer ${session.token}` });

    const follow = async (follower: ContractClient = client) => {
      const controller = new AbortController();

      const stream = await follower.live.follow({}, { signal: controller.signal });

      const events: unknown[] = [];

      streams.push(controller);

      void (async () => {
        try {
          for await (const event of stream) {
            const copy =
              typeof event === 'object' && event !== null
                ? Object.fromEntries(Object.entries(event))
                : event;

            events.push(copy);
          }
        } catch (error: unknown) {
          // A stream the test aborted ends here too; only a test that waits for an end reads it.
          events.push({
            ended: error instanceof Error && 'code' in error ? error.code : 'aborted',
          });
        }
      })();

      return events;
    };

    const readLastCookie = () => setCookies.at(-1) ?? null;

    return { running, client, follow, openClient, readLastCookie, session };
  };

  return { clock, startHost };
}

test('it posts a client message once across a restart of the standard distribution', async () => {
  const ctx = setupTest();

  const first = await ctx.startHost();

  const clientMessageID = crypto.randomUUID();

  const sent = await first.client.conversation.send({
    clientMessageID,
    text: 'Pick up the parcel',
  });

  await first.running.stop();

  const second = await ctx.startHost();

  const retry = await second.client.conversation.send({
    clientMessageID,
    text: 'Pick up the parcel',
  });

  const read = await second.client.conversation.read({});

  expect({ sent, retry, texts: read.messages.map((message) => message.state) }).toStrictEqual({
    sent: { messageID: expect.any(String), duplicate: false },
    retry: { messageID: sent.messageID, duplicate: true },
    texts: ['present'],
  });
});

test('it answers HELD for a post the policy holds, and posts it once the owner approves', async () => {
  const ctx = setupTest();

  const host = await ctx.startHost({
    ...buildNixiePolicy([]),
    'conversation.post': () => ({ kind: 'hold', reason: 'every post waits in this test' }),
  });

  const held = await host.client.conversation
    .send({ clientMessageID: crypto.randomUUID(), text: 'Door code QX7ZK-DOOR-5521-WREN' })
    .catch((error: unknown) => error);

  const listed = await host.client.approvals.list({});

  const holdID = listed.holds[0]?.holdID ?? '';
  const cardHash = listed.holds[0]?.cardHash ?? '';

  const answered = await host.client.approvals.answer({ holdID, verdict: 'approve', cardHash });
  const read = await host.client.conversation.read({});
  const activity = await host.client.activity.list({ limit: 200 });

  const core = activity.entries.filter((entry) => entry.kind.startsWith('core.'));

  expect({
    held: held instanceof Error && 'code' in held ? [held.code, readErrorStatus(held)] : null,
    listed: listed.holds.map((hold) => [hold.operation, hold.actor, hold.card]),
    answered,
    read: read.messages.map((message) => (message.state === 'present' ? message.text : null)),
    core: core.map((entry) => [entry.kind, entry.operation, entry.outcome]),
    words: JSON.stringify(activity).includes('QX7ZK-DOOR-5521-WREN'),
  }).toStrictEqual({
    held: ['HELD', 409],
    listed: [
      [
        'conversation.post',
        'owner',
        {
          sentence: 'Post a message in the conversation',
          fields: [{ label: 'Message', value: 'Door code QX7ZK-DOOR-5521-WREN' }],
          approveLabel: 'Post',
        },
      ],
    ],
    answered: { state: 'done' },
    read: ['Door code QX7ZK-DOOR-5521-WREN'],
    core: [
      ['core.held', 'conversation.post', null],
      ['core.settled', 'conversation.post', 'done'],
    ],
    words: false,
  });
});

test('it answers DENIED for a forget the policy denies, and keeps the message', async () => {
  const ctx = setupTest();

  const host = await ctx.startHost({
    ...buildNixiePolicy([]),
    'conversation.forget': () => ({ kind: 'deny', reason: 'forgetting is off in this test' }),
  });

  const sent = await host.client.conversation.send({
    clientMessageID: crypto.randomUUID(),
    text: 'Keep me',
  });

  const denied = await host.client.conversation
    .forget({ messageID: sent.messageID })
    .catch((error: unknown) => error);

  const read = await host.client.conversation.read({});

  expect({
    denied:
      denied instanceof Error && 'code' in denied ? [denied.code, readErrorStatus(denied)] : null,
    state: read.messages[0]?.state,
  }).toStrictEqual({ denied: ['DENIED', 403], state: 'present' });
});

test('it streams a reminder that arrives with no signal, as a message from its sender', async () => {
  const ctx = setupTest();

  const host = await ctx.startHost();
  const events = await host.follow();

  const owner = host.running.actors().find((actor) => actor.role === 'owner');

  invariant(owner, 'no owner actor');

  await host.running.client(owner).call('reminders.set', {
    text: 'Stretch',
    dueAtMs: Date.UTC(2031, 2, 4, 9, 5, 0),
  });

  ctx.clock.advance(10 * 60_000);

  await host.running.idle();

  ctx.clock.advance(10 * 60_000);

  await host.running.idle();

  await waitFor(() => {
    expect(events).toContainEqual({
      kind: 'message',
      message: expect.objectContaining({ from: 'sender', sender: 'reminders' }),
    });
  });
});

test('it posts a held keyed send once when the owner approves it and its retry', async () => {
  const ctx = setupTest();

  const host = await ctx.startHost({
    ...buildNixiePolicy([]),
    'conversation.post': () => ({ kind: 'hold', reason: 'every post waits in this test' }),
  });

  const clientMessageID = crypto.randomUUID();

  for (let attempt = 0; attempt < 2; attempt++) {
    await host.client.conversation
      .send({ clientMessageID, text: 'Book the vet' })
      .catch((error: unknown) => error);
  }

  const listed = await host.client.approvals.list({});

  const answers = [];

  for (const hold of listed.holds) {
    const answered = await host.client.approvals.answer({
      holdID: hold.holdID,
      verdict: 'approve',
      cardHash: hold.cardHash,
    });

    answers.push(answered);
  }

  const read = await host.client.conversation.read({});

  expect({ cards: listed.holds.length, answers, count: read.messages.length }).toStrictEqual({
    cards: 2,
    answers: [{ state: 'done' }, { state: 'done' }],
    count: 1,
  });
});

test('it lists, reads and forgets the notebook, and never shows a private note or version to the owner', async () => {
  const ctx = setupTest();

  const host = await ctx.startHost();

  const assistant = host.running.actors().find((actor) => actor.role === 'assistant');

  invariant(assistant, 'no assistant actor');

  const notes = host.running.client(assistant);

  const open = await notes.call('notebook.write', {
    title: 'Garden plan',
    body: 'Beans by the fence',
    tags: ['garden'],
    isPrivate: false,
  });

  const hidden = await notes.call('notebook.write', {
    title: 'Surprise party',
    body: 'Cake on Friday',
    tags: [],
    isPrivate: true,
  });

  invariant(open.kind === 'done' && hidden.kind === 'done', 'a note was not written');

  const openID = open.value.noteID;

  await notes.call('notebook.edit', {
    noteID: openID,
    isPrivate: true,
    body: 'Shed key under the pot',
  });

  await notes.call('notebook.edit', { noteID: openID, isPrivate: false, body: 'Beans and peas' });

  const listed = await host.client.notebook.list({});
  const found = await host.client.notebook.list({ query: 'peas' });
  const read = await host.client.notebook.read({ noteID: openID });
  const versions = await host.client.notebook.versions({ noteID: openID });

  const privateRead = await host.client.notebook
    .read({ noteID: hidden.value.noteID })
    .catch((error: unknown) => error);

  const forgot = await host.client.notebook.forget({ noteID: openID, version: read.version });
  const after = await host.client.notebook.list({});

  expect({
    listed: listed.notes.map((note) => note.title),
    found: found.notes.map((note) => note.title),
    body: read.body,
    versions: versions.versions.map((version) => [version.version, version.hidden, version.author]),
    words: JSON.stringify([listed, read, versions]).includes('Shed key'),
    privateRead: privateRead instanceof Error && 'code' in privateRead ? privateRead.code : null,
    forgot,
    after: after.notes,
  }).toStrictEqual({
    listed: ['Garden plan'],
    found: ['Garden plan'],
    body: 'Beans and peas',
    versions: [
      [1, false, 'assistant'],
      [2, true, 'assistant'],
      [3, false, 'assistant'],
    ],
    words: false,
    privateRead: 'NOT_FOUND',
    forgot: { state: 'forgotten' },
    after: [],
  });
});

test('it lists and cancels a reminder, and answers a second cancel and an unknown ID', async () => {
  const ctx = setupTest();

  const host = await ctx.startHost();

  const owner = host.running.actors().find((actor) => actor.role === 'owner');

  invariant(owner, 'no owner actor');

  const set = await host.running.client(owner).call('reminders.set', {
    text: 'Renew the library books',
    dueAtMs: Date.UTC(2031, 2, 5, 9, 0, 0),
  });

  invariant(set.kind === 'done' && set.value.kind === 'set', 'the reminder was not set');

  const reminderID = set.value.reminderID;

  const listed = await host.client.reminders.list({});
  const cancelled = await host.client.reminders.cancel({ reminderID });
  const again = await host.client.reminders.cancel({ reminderID });
  const upcoming = await host.client.reminders.list({});
  const all = await host.client.reminders.list({ include: 'all' });

  const unknown = await host.client.reminders
    .cancel({ reminderID: 'no-such-reminder' })
    .catch((error: unknown) => error);

  expect({
    listed: listed.reminders.map((reminder) => [reminder.text, reminder.state]),
    cancelled,
    again,
    upcoming: upcoming.reminders,
    all: all.reminders.map((reminder) => reminder.state),
    unknown:
      unknown instanceof Error && 'code' in unknown
        ? [unknown.code, readErrorStatus(unknown)]
        : null,
  }).toStrictEqual({
    listed: [['Renew the library books', 'scheduled']],
    cancelled: { state: 'cancelled' },
    again: { state: 'already-cancelled' },
    upcoming: [],
    all: ['cancelled'],
    unknown: ['NOT_FOUND', 404],
  });
});

test('it refuses a notebook forget at a version the note moved past, and keeps the note', async () => {
  const ctx = setupTest();

  const host = await ctx.startHost();

  const assistant = host.running.actors().find((actor) => actor.role === 'assistant');

  invariant(assistant, 'no assistant actor');

  const notes = host.running.client(assistant);

  const written = await notes.call('notebook.write', {
    title: 'Bike service',
    body: 'Chain and brakes',
    tags: [],
    isPrivate: false,
  });

  invariant(written.kind === 'done', 'the note was not written');

  const noteID = written.value.noteID;

  const seen = await host.client.notebook.read({ noteID });

  await notes.call('notebook.edit', { noteID, body: 'Chain, brakes and SYNTH-5521' });

  const stale = await host.client.notebook
    .forget({ noteID, version: seen.version })
    .catch((error: unknown) => error);

  const kept = await host.client.notebook.read({ noteID });
  const forgot = await host.client.notebook.forget({ noteID, version: kept.version });

  const repeat = await host.client.notebook
    .forget({ noteID, version: kept.version })
    .catch((error: unknown) => error);

  const shown = [stale, repeat].map((error) =>
    error instanceof Error && 'code' in error ? [error.code, readErrorStatus(error)] : null,
  );

  expect({ shown, kept: kept.body, forgot }).toStrictEqual({
    shown: [
      ['STALE_VERSION', 409],
      ['NOT_FOUND', 404],
    ],
    kept: 'Chain, brakes and SYNTH-5521',
    forgot: { state: 'forgotten' },
  });
});

test('it answers NOT_FOUND to every notebook procedure on a private note, and forgets nothing', async () => {
  const ctx = setupTest();

  const host = await ctx.startHost();

  const assistant = host.running.actors().find((actor) => actor.role === 'assistant');

  invariant(assistant, 'no assistant actor');

  const notes = host.running.client(assistant);

  const written = await notes.call('notebook.write', {
    title: 'Gift idea',
    body: 'A kite',
    tags: [],
    isPrivate: true,
  });

  invariant(written.kind === 'done', 'the note was not written');

  const noteID = written.value.noteID;

  const refused = await Promise.all([
    host.client.notebook.read({ noteID }).catch((error: unknown) => error),
    host.client.notebook.versions({ noteID }).catch((error: unknown) => error),
    host.client.notebook.forget({ noteID, version: 1 }).catch((error: unknown) => error),
  ]);

  const kept = await notes.call('notebook.read', { noteID });

  expect({
    refused: refused.map((error) =>
      error instanceof Error && 'code' in error ? [error.code, readErrorStatus(error)] : null,
    ),
    kept: kept.kind === 'done' && kept.value.kind === 'found' ? kept.value.note.state : null,
  }).toStrictEqual({
    refused: [
      ['NOT_FOUND', 404],
      ['NOT_FOUND', 404],
      ['NOT_FOUND', 404],
    ],
    kept: 'active',
  });
});

test('it pages the notebook and gives no next after the last page, even when it is full', async () => {
  const ctx = setupTest();

  const host = await ctx.startHost();

  const assistant = host.running.actors().find((actor) => actor.role === 'assistant');

  invariant(assistant, 'no assistant actor');

  for (const title of ['One', 'Two', 'Three', 'Four']) {
    await host.running
      .client(assistant)
      .call('notebook.write', { title, body: 'x', tags: [], isPrivate: false });

    ctx.clock.advance(1000);
  }

  const first = await host.client.notebook.list({ limit: 2 });
  const second = await host.client.notebook.list({ limit: 2, after: first.next ?? '' });

  expect({
    first: [first.notes.map((note) => note.title), first.next === null],
    second: [second.notes.map((note) => note.title), second.next],
  }).toStrictEqual({
    first: [['Four', 'Three'], false],
    second: [['Two', 'One'], null],
  });
});

test('#sessions.enrol sets a host-only HttpOnly Secure SameSite=Lax cookie that signs later calls in', async () => {
  const ctx = setupTest();

  const host = await ctx.startHost();
  const issued = await host.client.sessions.issueCode({ clientActionID: crypto.randomUUID() });

  ctx.clock.advance(1);

  const enrolled = await host.openClient({}).sessions.enrol({
    clientActionID: crypto.randomUUID(),
    code: issued.code,
    deviceName: 'Kitchen tablet',
    tokenDelivery: 'cookie',
  });

  const cookie = host.readLastCookie() ?? '';
  const browser = host.openClient({ cookie: cookie.split(';')[0] ?? '' });

  const listed = await browser.sessions.list({});

  expect(enrolled).toStrictEqual({ sessionID: expect.any(String) });

  expect(cookie).toMatch(
    /^nixie_session=[\w-]{43}; Path=\/; HttpOnly; Secure; SameSite=Lax; Max-Age=34560000$/u,
  );

  expect(listed.sessions.map((entry) => [entry.deviceName, entry.current])).toStrictEqual([
    ['Test laptop', false],
    ['Kitchen tablet', true],
  ]);
});

test('#sessions.enrol sends no cookie to a client that takes a bearer token', async () => {
  const ctx = setupTest();

  const host = await ctx.startHost();
  const issued = await host.client.sessions.issueCode({ clientActionID: crypto.randomUUID() });

  const enrolled = await host.openClient({}).sessions.enrol({
    clientActionID: crypto.randomUUID(),
    code: issued.code,
    deviceName: 'Phone',
    tokenDelivery: 'bearer',
  });

  expect(enrolled).toStrictEqual({ sessionID: expect.any(String), token: expect.any(String) });
  expect(host.readLastCookie()).toBeNull();
});

test('#sessions.enrol refuses a used code with ENROLMENT_CODE_INVALID and 400', async () => {
  const ctx = setupTest();

  const host = await ctx.startHost();
  const issued = await host.client.sessions.issueCode({ clientActionID: crypto.randomUUID() });

  const stranger = host.openClient({});

  await stranger.sessions.enrol({
    clientActionID: crypto.randomUUID(),
    code: issued.code,
    deviceName: 'Phone',
    tokenDelivery: 'bearer',
  });

  const refused = await stranger.sessions
    .enrol({
      clientActionID: crypto.randomUUID(),
      code: issued.code,
      deviceName: 'Tablet',
      tokenDelivery: 'bearer',
    })
    .catch((error: unknown) => error);

  const refusedShown =
    refused instanceof Error && 'code' in refused ? [refused.code, readErrorStatus(refused)] : null;

  expect(refusedShown).toStrictEqual(['ENROLMENT_CODE_INVALID', 400]);
});

test('#sessions.revoke refuses every later call from the revoked session with 401, and answers a second revoke with the first time', async () => {
  const ctx = setupTest();

  const host = await ctx.startHost();
  const issued = await host.client.sessions.issueCode({ clientActionID: crypto.randomUUID() });

  const phone = await host.openClient({}).sessions.enrol({
    clientActionID: crypto.randomUUID(),
    code: issued.code,
    deviceName: 'Phone',
    tokenDelivery: 'bearer',
  });

  const phoneClient = host.openClient({ authorization: `Bearer ${phone.token ?? ''}` });

  const before = await phoneClient.conversation.read({});

  const first = await host.client.sessions.revoke({
    clientActionID: crypto.randomUUID(),
    sessionID: phone.sessionID,
  });

  ctx.clock.advance(60_000);

  const second = await host.client.sessions.revoke({
    clientActionID: crypto.randomUUID(),
    sessionID: phone.sessionID,
  });

  const after = await phoneClient.conversation.read({}).catch((error: unknown) => error);

  expect(before.messages).toStrictEqual([]);
  expect(second).toStrictEqual(first);

  const afterShown =
    after instanceof Error && 'code' in after ? [after.code, readErrorStatus(after)] : null;

  expect(afterShown).toStrictEqual(['UNAUTHORIZED', 401]);
});

test('#sessions.revoke refuses a session ID nixie never issued with SESSION_NOT_FOUND and 404', async () => {
  const ctx = setupTest();

  const host = await ctx.startHost();

  const refused = await host.client.sessions
    .revoke({ clientActionID: crypto.randomUUID(), sessionID: 'never-issued' })
    .catch((error: unknown) => error);

  const refusedShown =
    refused instanceof Error && 'code' in refused ? [refused.code, readErrorStatus(refused)] : null;

  expect(refusedShown).toStrictEqual(['SESSION_NOT_FOUND', 404]);
});

test('#sessions.revoke drops the cookie of a browser that revokes its own session', async () => {
  const ctx = setupTest();

  const host = await ctx.startHost();
  const issued = await host.client.sessions.issueCode({ clientActionID: crypto.randomUUID() });

  const enrolled = await host.openClient({}).sessions.enrol({
    clientActionID: crypto.randomUUID(),
    code: issued.code,
    deviceName: 'Kitchen tablet',
    tokenDelivery: 'cookie',
  });

  const browser = host.openClient({ cookie: (host.readLastCookie() ?? '').split(';')[0] ?? '' });

  await browser.sessions.revoke({
    clientActionID: crypto.randomUUID(),
    sessionID: enrolled.sessionID,
  });

  expect(host.readLastCookie()).toBe(
    'nixie_session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0',
  );
});

test('#sessions.signOut ends the session and drops its cookie', async () => {
  const ctx = setupTest();

  const host = await ctx.startHost();
  const issued = await host.client.sessions.issueCode({ clientActionID: crypto.randomUUID() });

  await host.openClient({}).sessions.enrol({
    clientActionID: crypto.randomUUID(),
    code: issued.code,
    deviceName: 'Kitchen tablet',
    tokenDelivery: 'cookie',
  });

  const browser = host.openClient({ cookie: (host.readLastCookie() ?? '').split(';')[0] ?? '' });

  const signedOut = await browser.sessions.signOut({});

  const dropped = host.readLastCookie();

  const after = await browser.sessions.list({}).catch((error: unknown) => error);

  expect(signedOut).toStrictEqual({ signedOutAtMs: ctx.clock.now() });
  expect(dropped).toBe('nixie_session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0');

  const afterShown =
    after instanceof Error && 'code' in after ? [after.code, readErrorStatus(after)] : null;

  expect(afterShown).toStrictEqual(['UNAUTHORIZED', 401]);
});

test('it refuses a call with a token nixie never issued with UNAUTHORIZED and 401', async () => {
  const ctx = setupTest();

  const host = await ctx.startHost();

  const refused = await host
    .openClient({ authorization: 'Bearer never-issued-token' })
    .conversation.read({})
    .catch((error: unknown) => error);

  const refusedShown =
    refused instanceof Error && 'code' in refused ? [refused.code, readErrorStatus(refused)] : null;

  expect(refusedShown).toStrictEqual(['UNAUTHORIZED', 401]);
});

test('it answers STOPPED with 503 while the host stops, and the session works after a restart', async () => {
  const ctx = setupTest();

  const first = await ctx.startHost();

  // While stop drains, core answers every call stopped, as it does a request that arrives then.
  const stopping = first.running.stop();

  const refused = await first.client.conversation.read({}).catch((error: unknown) => error);

  await stopping;

  const refusedShown =
    refused instanceof Error && 'code' in refused ? [refused.code, readErrorStatus(refused)] : null;

  const second = await ctx.startHost();
  const read = await second.client.conversation.read({});

  expect({ refusedShown, read: read.messages }).toStrictEqual({
    refusedShown: ['STOPPED', 503],
    read: [],
  });
});

test("it grants devices to the owner's client alone, and the operator's code to no role", () => {
  expect(nixieGrants.assistant.filter((name) => name.startsWith('devices.'))).toStrictEqual([]);

  expect(nixieGrants.owner.filter((name) => name.startsWith('devices.'))).toStrictEqual([
    'devices.issue-code',
    'devices.enrol',
    'devices.check',
    'devices.list',
    'devices.revoke',
    'devices.sign-out',
  ]);

  expect(nixieHostGrant).toStrictEqual(['devices.issue-operator-code']);

  // The API calls with the owner's grant, so no role's grant may name the operator's code.
  expect(
    new Set<string>(Object.values(nixieGrants).flat()).has('devices.issue-operator-code'),
  ).toBe(false);
});

test("it enrols a new browser with the operator's code while another session is live", async () => {
  const ctx = setupTest();

  const host = await ctx.startHost();
  const issued = await host.running.hostClient().call('devices.issue-operator-code', {});

  invariant(issued.kind === 'done', 'the operator code was refused');

  ctx.clock.advance(1);

  await host.openClient({}).sessions.enrol({
    clientActionID: crypto.randomUUID(),
    code: issued.value.code,
    deviceName: 'New laptop',
    tokenDelivery: 'cookie',
  });

  const listed = await host.client.sessions.list({});

  expect(listed.sessions.map((session) => session.deviceName)).toStrictEqual([
    'Test laptop',
    'New laptop',
  ]);
});

test('#live.follow ends the stream of a session once it is revoked', async () => {
  const ctx = setupTest();

  const host = await ctx.startHost();
  const issued = await host.client.sessions.issueCode({ clientActionID: crypto.randomUUID() });

  const phone = await host.openClient({}).sessions.enrol({
    clientActionID: crypto.randomUUID(),
    code: issued.code,
    deviceName: 'Phone',
    tokenDelivery: 'bearer',
  });

  const events = await host.follow(
    host.openClient({ authorization: `Bearer ${phone.token ?? ''}` }),
  );

  await waitFor(() => {
    expect(events).toContainEqual({ kind: 'opened' });
  });

  await host.client.sessions.revoke({
    clientActionID: crypto.randomUUID(),
    sessionID: phone.sessionID,
  });

  ctx.clock.advance(5000);

  await waitFor(() => {
    expect(events).toContainEqual({ ended: 'UNAUTHORIZED' });
  });
});

test("it shows a held private note's card with none of its words, and a public note's card with them", async () => {
  const ctx = setupTest();

  const host = await ctx.startHost({
    ...buildNixiePolicy([{ id: 'allow-every-call', outcome: 'allow', hasCondition: false }]),
    'notebook.write': () => ({ kind: 'hold', reason: 'every note waits in this test' }),
  });

  const assistant = host.running.actors().find((actor) => actor.role === 'assistant');

  invariant(assistant, 'no assistant actor');

  const notes = host.running.client(assistant);

  await notes.call('notebook.write', {
    title: 'Gift ideas for the anniversary',
    body: 'A pottery class at the riverside studio',
    tags: ['surprise'],
    isPrivate: true,
  });

  ctx.clock.advance(1);

  await notes.call('notebook.write', {
    title: 'Bike service',
    body: 'Book the chain swap before spring',
    tags: [],
    isPrivate: false,
  });

  const listed = await host.client.approvals.list({});

  const shown = JSON.stringify(listed);

  expect(listed.holds.map((hold) => hold.card)).toStrictEqual([
    { sentence: 'Write a private note', fields: [], approveLabel: 'Write note' },
    {
      sentence: 'Write a note',
      fields: [
        { label: 'Title', value: 'Bike service' },
        { label: 'Text', value: 'Book the chain swap before spring' },
      ],
      approveLabel: 'Write note',
    },
  ]);

  expect(
    ['anniversary', 'pottery', 'surprise'].filter((word) => shown.includes(word)),
  ).toStrictEqual([]);
});

test("it shows a held edit of a private note as a note the owner can't read", async () => {
  const ctx = setupTest();

  const host = await ctx.startHost({
    ...buildNixiePolicy([{ id: 'allow-every-call', outcome: 'allow', hasCondition: false }]),
    'notebook.edit': () => ({ kind: 'hold', reason: 'every edit waits in this test' }),
  });

  const assistant = host.running.actors().find((actor) => actor.role === 'assistant');

  invariant(assistant, 'no assistant actor');

  const notes = host.running.client(assistant);

  const written = await notes.call('notebook.write', {
    title: 'Gift ideas',
    body: 'A pottery class',
    tags: [],
    isPrivate: true,
  });

  invariant(written.kind === 'done', 'the note was not written');

  await notes.call('notebook.edit', { noteID: written.value.noteID, body: 'A glassblowing class' });

  const listed = await host.client.approvals.list({});

  const shown = JSON.stringify(listed);

  expect(listed.holds.map((hold) => hold.card)).toStrictEqual([
    {
      sentence: "Change a note you can't read: it is private, or gone",
      fields: [],
      approveLabel: 'Change note',
    },
  ]);

  expect(['Gift', 'pottery', 'glassblowing'].filter((word) => shown.includes(word))).toStrictEqual(
    [],
  );
});

test("it shows a held reminder's words and time on its card", async () => {
  const ctx = setupTest();

  const host = await ctx.startHost({
    ...buildNixiePolicy([{ id: 'allow-every-call', outcome: 'allow', hasCondition: false }]),
    'reminders.set': () => ({ kind: 'hold', reason: 'every reminder waits in this test' }),
  });

  const assistant = host.running.actors().find((actor) => actor.role === 'assistant');

  invariant(assistant, 'no assistant actor');

  await host.running.client(assistant).call('reminders.set', {
    text: 'Water the ferns',
    dueAtMs: Date.UTC(2031, 2, 4, 18, 0, 0),
  });

  const listed = await host.client.approvals.list({});

  expect(listed.holds.map((hold) => hold.card)).toStrictEqual([
    {
      sentence: 'Set a reminder',
      fields: [
        { label: 'Reminder', value: 'Water the ferns' },
        { label: 'Due', value: '2031-03-04T18:00:00.000Z' },
      ],
      approveLabel: 'Set reminder',
    },
  ]);
});

test('it refuses an approval as CARD_STALE once the note changed after its card was shown', async () => {
  const ctx = setupTest();

  const host = await ctx.startHost({
    ...buildNixiePolicy([{ id: 'allow-every-call', outcome: 'allow', hasCondition: false }]),
    'notebook.forget': () => ({ kind: 'hold', reason: 'every forget waits in this test' }),
  });

  const assistant = host.running.actors().find((actor) => actor.role === 'assistant');
  const owner = host.running.actors().find((actor) => actor.role === 'owner');

  invariant(assistant && owner, 'no assistant or owner actor');

  const notes = host.running.client(assistant);

  const written = await notes.call('notebook.write', {
    title: 'Bike service',
    body: 'Book the chain swap',
    tags: [],
    isPrivate: false,
  });

  invariant(written.kind === 'done', 'the note was not written');

  const noteID = written.value.noteID;

  await notes.call('notebook.forget', { noteID, version: 1 });

  const shown = await host.client.approvals.list({});

  await notes.call('notebook.edit', { noteID, version: 1, body: 'Chain swapped; book the brakes' });

  const stale = await host.client.approvals
    .answer({
      holdID: shown.holds[0]?.holdID ?? '',
      verdict: 'approve',
      cardHash: shown.holds[0]?.cardHash ?? '',
    })
    .catch((error: unknown) => error);

  const refreshed = await host.client.approvals.list({});

  const approved = await host.client.approvals.answer({
    holdID: refreshed.holds[0]?.holdID ?? '',
    verdict: 'approve',
    cardHash: refreshed.holds[0]?.cardHash ?? '',
  });

  const kept = await host.running.client(owner).call('notebook.read', { noteID });

  expect({
    stale: stale instanceof Error && 'code' in stale ? [stale.code, readErrorStatus(stale)] : null,
    refreshed: refreshed.holds.map((hold) => hold.card),
    approved,
    kept: kept.kind === 'done' && kept.value.kind === 'found' ? kept.value.note.version : null,
  }).toStrictEqual({
    stale: ['CARD_STALE', 409],
    refreshed: [
      {
        sentence:
          'Forget the note “Bike service”, which changed after it was read; approving changes nothing',
        fields: [
          { label: 'Read at version', value: '1' },
          { label: 'Now at version', value: '2' },
        ],
        approveLabel: 'Forget note',
        canApprove: false,
      },
    ],
    approved: { state: 'done' },
    kept: 2,
  });
});

test('it forgets a held note at the version its card showed', async () => {
  const ctx = setupTest();

  const host = await ctx.startHost({
    ...buildNixiePolicy([{ id: 'allow-every-call', outcome: 'allow', hasCondition: false }]),
    'notebook.forget': () => ({ kind: 'hold', reason: 'every forget waits in this test' }),
  });

  const assistant = host.running.actors().find((actor) => actor.role === 'assistant');
  const owner = host.running.actors().find((actor) => actor.role === 'owner');

  invariant(assistant && owner, 'no assistant or owner actor');

  const notes = host.running.client(assistant);

  const written = await notes.call('notebook.write', {
    title: 'Old receipt',
    body: 'Paid in March',
    tags: [],
    isPrivate: false,
  });

  invariant(written.kind === 'done', 'the note was not written');

  await notes.call('notebook.forget', { noteID: written.value.noteID, version: 1 });

  const listed = await host.client.approvals.list({});

  const approved = await host.client.approvals.answer({
    holdID: listed.holds[0]?.holdID ?? '',
    verdict: 'approve',
    cardHash: listed.holds[0]?.cardHash ?? '',
  });

  const gone = await host.running
    .client(owner)
    .call('notebook.read', { noteID: written.value.noteID });

  expect({ card: listed.holds[0]?.card, approved, gone }).toStrictEqual({
    card: {
      sentence: 'Forget the note “Old receipt” and every version of it',
      fields: [{ label: 'Read at version', value: '1' }],
      approveLabel: 'Forget note',
    },
    approved: { state: 'done' },
    gone: { kind: 'done', value: { kind: 'not-found' } },
  });
});

test('it answers not found to a file read or run forget that names nothing kept, with no code image set', async () => {
  const ctx = setupTest();

  const host = await ctx.startHost();
  const read = await host.client.files.read({ file: 'any-file' }).catch((error: unknown) => error);

  const forgot = await host.client.files
    .forgetRun({ run: 'any-run' })
    .catch((error: unknown) => error);

  expect(
    [read, forgot].map((error) =>
      error instanceof Error && 'code' in error ? [error.code, readErrorStatus(error)] : null,
    ),
  ).toStrictEqual([
    ['FILE_NOT_FOUND', 404],
    ['NOT_FOUND', 404],
  ]);
});

test("it lists the assistant's memory change to the owner", async () => {
  const ctx = setupTest();

  const host = await ctx.startHost();

  const assistant = host.running.actors().find((actor) => actor.role === 'assistant');

  invariant(assistant, 'no assistant actor');

  const remembered = await host.running.client(assistant).call('memory.remember', {
    text: 'The spare bike lock key is in the blue tin',
    subject: 'owner',
    eventIDs: [],
    gist: '',
    topic: '',
    triggers: [],
    untilMs: null,
    isPinned: false,
  });

  invariant(remembered.kind === 'done' && remembered.value.kind === 'written', 'not remembered');

  const listed = await host.client.memory.notices({});

  expect(
    listed.notices.map((notice) => [notice.actor, notice.change, notice.text, notice.undo]),
  ).toStrictEqual([
    ['assistant', 'remembered', 'The spare bike lock key is in the blue tin', 'available'],
  ]);
});

test("it undoes the assistant's memory change through the owner's grant", async () => {
  const ctx = setupTest();

  const host = await ctx.startHost();

  const assistant = host.running.actors().find((actor) => actor.role === 'assistant');

  invariant(assistant, 'no assistant actor');

  const remembered = await host.running.client(assistant).call('memory.remember', {
    text: 'The spare bike lock key is in the blue tin',
    subject: 'owner',
    eventIDs: [],
    gist: '',
    topic: '',
    triggers: [],
    untilMs: null,
    isPinned: false,
  });

  invariant(remembered.kind === 'done' && remembered.value.kind === 'written', 'not remembered');

  const listed = await host.client.memory.notices({});
  const undone = await host.client.memory.undo({ notice: listed.notices[0]?.noticeID ?? '' });

  expect(undone.itemID).toBe(remembered.value.itemID);

  const after = await host.client.memory.notices({});

  expect(after.notices.map((notice) => notice.undo)).toStrictEqual(['undone']);
});

test("it lists the assistant's tasks to the owner, names the task on its held call's card, and stops it", async () => {
  const ctx = setupTest();

  const host = await ctx.startHost({
    ...buildNixiePolicy([{ id: 'allow-every-call', outcome: 'allow', hasCondition: false }]),
    'reminders.set': () => ({ kind: 'hold', reason: 'a task reminder waits in this test' }),
  });

  const assistant = host.running.actors().find((actor) => actor.role === 'assistant');

  invariant(assistant, 'no assistant actor');

  const started = await host.running.client(assistant).call('tasks.start', {
    name: 'Seed order',
    brief: 'Compare three seed catalogues.',
    tools: ['reminders_set'],
  });

  invariant(started.kind === 'done' && started.value.kind === 'started', 'the task did not start');

  const taskID = started.value.taskID;

  await host.running
    .client(assistant, { taskID })
    .call('reminders.set', { text: 'Order the beans', dueAtMs: Date.UTC(2031, 2, 5, 9, 0, 0) });

  const listed = await host.client.tasks.list({});
  const cards = await host.client.approvals.list({});
  const stopped = await host.client.tasks.stop({ taskID });
  const afterStop = await host.client.approvals.list({});
  const ended = await host.client.tasks.list({ include: 'all' });

  expect({
    listed,
    context: cards.holds.map((hold) => hold.context),
    stopped,
    afterStop: afterStop.holds,
    ended: ended.tasks.map((task) => [task.name, task.state]),
  }).toStrictEqual({
    listed: {
      tasks: [
        {
          taskID,
          name: 'Seed order',
          state: 'running',
          report: null,
          createdAtMs: expect.any(Number),
          endedAtMs: null,
        },
      ],
    },
    context: [{ taskID, taskName: 'Seed order', jobID: null }],
    stopped: { state: 'stopped' },
    afterStop: [],
    ended: [['Seed order', 'stopped']],
  });
});

test('it answers NOT_FOUND to a stop of a task nixie never had', async () => {
  const ctx = setupTest();

  const host = await ctx.startHost();

  const stopped = await host.client.tasks
    .stop({ taskID: 'no-such-task' })
    .catch((error: unknown) => error);

  const shown =
    stopped instanceof Error && 'code' in stopped ? [stopped.code, readErrorStatus(stopped)] : null;

  expect(shown).toStrictEqual(['NOT_FOUND', 404]);
});
