import { expect, onTestFinished, spyOn, test } from 'bun:test';
import { buildRPCLink, clientHeaderName, readErrorStatus } from '@heynixie/contract';
import type { ContractClient, ContractInputs } from '@heynixie/contract';
import { field } from '@heynixie/kernel';
import { createORPCClient } from '@orpc/client';
import { isRecord } from '@zgeoff/std';
import { waitFor } from '@zgeoff/testing';
import { createFakeClock } from '@zgeoff/testing/clock';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { createHTTPTransport } from './create-http-transport.ts';
import { createLiveFeeds } from './live/create-live-feeds.ts';
import { createCapabilityStandIn } from './test-utils/create-capability-stand-in.ts';
import { createSessionStandIn } from './test-utils/create-session-stand-in.ts';
import { procedureCalls } from './test-utils/procedure-calls.ts';

function setupTest() {
  const baseURL = 'http://nixie.test';
  const streams: { controller: AbortController; done: Promise<void> }[] = [];

  onTestFinished(async () => {
    for (const stream of streams) {
      stream.controller.abort();
    }

    await Promise.all(streams.map((stream) => stream.done));
  });

  const clock = createFakeClock({ startMs: 1000 });
  const sessions = createSessionStandIn();
  const lines: Readonly<Record<string, unknown>>[] = [];
  const uuids = { made: 0 };

  const live = createLiveFeeds({
    clock,
    ids: {
      uuid: () => {
        uuids.made += 1;

        return `feed-${String(uuids.made)}`;
      },
    },
    log: (event, fields) => {
      lines.push({ event, ...fields });
    },
  });

  const actedOn: string[] = [];
  const refusals: { failure: string | null } = { failure: null };
  const head: { failure: string | null } = { failure: null };
  const acts: { failure: string | null } = { failure: null };

  // The session of each capability that the transport opened.
  const opened: string[] = [];

  const you = createCapabilityStandIn({
    'example.write': {
      listing: {
        description: 'Writes a note.',
        input: { type: 'object', properties: { text: { type: 'string' } } },
        output: { type: 'object', properties: { noteID: { type: 'string' } } },
        refusal: { type: 'object', properties: { code: { const: 'too-long' } } },
      },
      run: (input) =>
        JSON.stringify(input).length > 40
          ? {
              kind: 'refused',
              actionID: 'action-1',
              refusal: { code: 'too-long', limit: 40 },
              sentence: 'Keep the note under 40 characters.',
            }
          : { kind: 'done', actionID: 'action-1', value: { noteID: 'note-1' } },
    },
    'example.widen': {
      listing: {
        description: 'Lets the assistant do more.',
        input: { type: 'object', properties: {} },
        output: { type: 'object', properties: {} },
        refusal: null,
      },
      run: (_input, presence) =>
        presence === null
          ? {
              kind: 'denied',
              actionID: 'action-5',
              reason: { text: 'This needs a tap.', credits: [], detail: { level: 'recent' } },
              canRetry: true,
            }
          : { kind: 'done', actionID: 'action-5', value: {} },
    },
    'example.revoke': {
      listing: {
        description: 'Revokes a session.',
        input: { type: 'object', properties: { sessionID: { type: 'string' } } },
        output: { type: 'object', properties: {} },
        refusal: null,
      },
      run: (input) => {
        const sessionID = isRecord(input) ? String(input['sessionID']) : '';

        sessions.revoke(sessionID);

        return { kind: 'done', actionID: 'action-2', value: {} };
      },
    },
    'example.lock': {
      listing: {
        description: 'Locks a browser while it runs.',
        input: { type: 'object', properties: { sessionID: { type: 'string' } } },
        output: { type: 'object', properties: { text: { type: 'string' } } },
        refusal: null,
      },
      run: (input) => {
        const sessionID = isRecord(input) ? String(input['sessionID']) : '';

        sessions.lock(sessionID, 'idle');

        return { kind: 'done', actionID: 'action-6', value: { text: 'the seeds are in the shed' } };
      },
    },
    'example.save-file': {
      listing: {
        description: 'Saves a file and returns its ID.',
        input: { type: 'object', properties: {} },
        output: z.toJSONSchema(field.file(), { io: 'output' }),
        refusal: null,
      },
      run: () => ({ kind: 'done', actionID: 'action-7', value: 'file-1' }),
    },
    'example.read-file': {
      listing: {
        description: 'Reads a file.',
        input: { type: 'object', properties: { name: { type: 'string' } } },
        output: { type: 'object', field: 'file', properties: {} },
        refusal: null,
      },
      run: (input) => {
        const name = isRecord(input) ? String(input['name']) : '';

        if (name === 'missing.png') {
          return { kind: 'failed', actionID: 'action-4', reason: 'no such file' };
        }

        return {
          kind: 'done',
          actionID: 'action-3',
          value: {
            name,
            mediaType: name.endsWith('.png') ? 'image/png' : 'text/html',
            base64: btoa('<b>bytes</b>'),
          },
        };
      },
    },
  });

  const openCapability = sessions.openOver(you);

  // What the transport passed on of each return from an outside sign-in.
  const returns: unknown[] = [];

  const transport = createHTTPTransport({
    openCapability: (caller) => {
      const capability = openCapability(caller);
      const name = caller.kind === 'session' ? caller.sessionID : caller.kind;

      opened.push(name);

      return {
        ...capability,
        actByName: (operation, input, options) => {
          actedOn.push(name);

          return acts.failure === null
            ? capability.actByName(operation, input, options)
            : Promise.reject(new RangeError(acts.failure));
        },
      };
    },
    listOffered: (caller) => {
      const name = caller.kind === 'session' ? caller.sessionID : caller.kind;

      opened.push(name);

      return Promise.resolve(you.listOffered());
    },
    live,
    signIn: {
      ...sessions,
      recordRefusedToken: (sessionID) =>
        refusals.failure === null
          ? sessions.recordRefusedToken(sessionID)
          : Promise.reject(new Error(refusals.failure)),
    },
    readHeadSeq: () =>
      head.failure === null ? you.readHeadSeq() : Promise.reject(new Error(head.failure)),
    readCurrentPreviews: () => Promise.resolve([]),
    clock,
    sessionRecheckMs: 60_000,
    files: null,
    finishSignIn: (asked) => {
      returns.push(asked);

      return Promise.resolve({ kind: 'finished', to: '/garden' });
    },
    connections: [],
    framePages: [
      {
        name: 'beds',
        answer: (path) =>
          path === 'ticket-1'
            ? Promise.resolve({ body: '<p>north bed</p>', mediaType: 'text/html' })
            : Promise.resolve(null),
      },
    ],
    origin: null,
    log: (event, fields) => {
      lines.push({ event, ...fields });
    },
  });

  const send = (url: string, init: RequestInit) => transport.answerRequest(new Request(url, init));

  const buildClient = (token: string | null): ContractClient =>
    createORPCClient<ContractClient>(
      buildRPCLink({
        baseURL,
        fetch: send,
        headers: {
          [clientHeaderName]: 'test',
          ...(token === null ? {} : { authorization: `Bearer ${token}` }),
        },
      }),
    );

  const signIn = async (code: string, sessionKind = 'app') => {
    sessions.issueCode(code, sessionKind);

    const enrolled = await buildClient(null).session.enrol({
      clientActionID: `enrol-${code}`,
      code,
      deviceName: 'Laptop',
      tokenDelivery: 'bearer',
    });

    return { sessionID: enrolled.sessionID, client: buildClient(enrolled.token ?? '') };
  };

  const follow = async (
    client: ContractClient,
    input: ContractInputs['live']['follow'],
    lastEventId?: string,
  ) => {
    const controller = new AbortController();

    const stream = await client.live.follow(input, {
      signal: controller.signal,
      ...(lastEventId === undefined ? {} : { lastEventId }),
    });

    const events: unknown[] = [];
    const state: { error: unknown } = { error: null };

    const done = (async () => {
      try {
        for await (const event of stream) {
          events.push(Object.fromEntries(Object.entries(event)));
        }
      } catch (error) {
        state.error = controller.signal.aborted ? null : error;
      }
    })();

    streams.push({ controller, done });

    const leave = async () => {
      controller.abort();

      await done;
    };

    return { events, state, leave };
  };

  return {
    failActs: (reason: string) => {
      acts.failure = reason;
    },
    failHeadSeq: (reason: string) => {
      head.failure = reason;
    },
    failRefusals: (reason: string) => {
      refusals.failure = reason;
    },
    baseURL,
    clock,
    sessions,
    lines,
    actedOn,
    opened,
    you,
    live,
    transport,
    returns,
    send,
    buildClient,
    signIn,
    follow,
  };
}

test('it runs nothing for a call without the client header, and answers 403', async () => {
  const ctx = setupTest();

  const response = await ctx.send(`${ctx.baseURL}/rpc/operations/act`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ json: { operation: 'example.write', input: { text: 'hi' } } }),
  });

  expect({ status: response.status, acts: ctx.you.acts }).toStrictEqual({ status: 403, acts: [] });
});

test('it refuses a GET to a procedure with 405, and runs nothing', async () => {
  const ctx = setupTest();

  const response = await ctx.send(`${ctx.baseURL}/rpc/operations/list`, {
    method: 'GET',
    headers: { [clientHeaderName]: 'test' },
  });

  expect({ status: response.status, acts: ctx.you.acts }).toStrictEqual({ status: 405, acts: [] });
});

test('it refuses a call without a session token with UNAUTHORIZED and 401', async () => {
  const ctx = setupTest();

  const failure = await ctx
    .buildClient(null)
    .operations.list({})
    .catch((error: unknown) => error);

  expect({ failure, status: readErrorStatus(failure) }).toStrictEqual({
    failure: expect.objectContaining({ code: 'UNAUTHORIZED' }),
    status: 401,
  });
});

test('it refuses a token nixie never issued with UNAUTHORIZED and 401', async () => {
  const ctx = setupTest();

  const failure = await ctx
    .buildClient('token-never')
    .operations.list({})
    .catch((error: unknown) => error);

  expect(readErrorStatus(failure)).toBe(401);
});

test('it answers STOPPED with 503 while the host stops, and runs nothing', async () => {
  const ctx = setupTest();

  const signedIn = await ctx.signIn('code-1');

  ctx.sessions.stop();

  const failure = await signedIn.client.operations
    .act({ operation: 'example.write', input: { text: 'hi' } })
    .catch((error: unknown) => error);

  expect({ status: readErrorStatus(failure), acts: ctx.you.acts }).toStrictEqual({
    status: 503,
    acts: [],
  });
});

test('it answers 500 to a call whose session check failed, runs nothing, and logs the class of the error alone', async () => {
  const ctx = setupTest();

  const signedIn = await ctx.signIn('code-1');

  ctx.sessions.fail(Object.assign(new Error('disk I/O error'), { code: 'SQLITE_IOERR' }));

  const failure = await signedIn.client.operations
    .act({ operation: 'example.write', input: { text: 'hi' } })
    .catch((error: unknown) => error);

  expect({
    status: readErrorStatus(failure),
    acts: ctx.you.acts,
    lines: ctx.lines,
  }).toStrictEqual({
    status: 500,
    acts: [],
    lines: [
      {
        event: 'web.session_check_failed',
        step: 'read-session',
        error: 'Error',
        code: 'SQLITE_IOERR',
      },
    ],
  });
});

test('#session.enrol sets a host-only HttpOnly Secure SameSite=Lax cookie that signs later calls in, and sends no token', async () => {
  const ctx = setupTest();

  ctx.sessions.issueCode('code-1');

  const enrolled = await ctx.send(`${ctx.baseURL}/rpc/session/enrol`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', [clientHeaderName]: 'test' },
    body: JSON.stringify({
      json: {
        clientActionID: 'enrol-1',
        code: 'code-1',
        deviceName: 'Phone',
        tokenDelivery: 'cookie',
      },
    }),
  });

  const cookie = enrolled.headers.get('set-cookie') ?? '';

  const current = await ctx.send(`${ctx.baseURL}/rpc/session/current`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      [clientHeaderName]: 'test',
      cookie: cookie.split(';')[0] ?? '',
    },
    body: JSON.stringify({ json: {} }),
  });

  expect({
    cookie,
    body: await enrolled.json(),
    current: await current.json(),
  }).toStrictEqual({
    cookie: 'nixie_session=token-1; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=34560000',
    body: { json: { sessionID: 'session-1' } },
    current: {
      json: {
        sessionID: 'session-1',
        sessionKind: 'app',
        deviceName: 'Phone',
        actor: { id: 'actor-you', label: 'you' },
        lock: {
          isLocked: false,
          lockNumber: 0,
          afterMinutes: null,
          locksAtMs: null,
          nowMs: expect.any(Number),
        },
      },
    },
  });
});

test('#session.enrol sends no cookie to a client that takes a bearer token, and gives it the token once', async () => {
  const ctx = setupTest();

  ctx.sessions.issueCode('code-1');

  const enrolled = await ctx.send(`${ctx.baseURL}/rpc/session/enrol`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', [clientHeaderName]: 'test' },
    body: JSON.stringify({
      json: {
        clientActionID: 'enrol-1',
        code: 'code-1',
        deviceName: 'CLI',
        tokenDelivery: 'bearer',
      },
    }),
  });

  expect({ cookie: enrolled.headers.get('set-cookie'), body: await enrolled.json() }).toStrictEqual(
    {
      cookie: null,
      body: { json: { sessionID: 'session-1', token: 'token-1' } },
    },
  );
});

test('#session.enrol refuses a used code with ENROLMENT_CODE_INVALID and 400', async () => {
  const ctx = setupTest();

  await ctx.signIn('code-1');

  const failure = await ctx
    .buildClient(null)
    .session.enrol({
      clientActionID: 'enrol-2',
      code: 'code-1',
      deviceName: 'Tablet',
      tokenDelivery: 'bearer',
    })
    .catch((error: unknown) => error);

  expect({ failure, status: readErrorStatus(failure) }).toStrictEqual({
    failure: expect.objectContaining({ code: 'ENROLMENT_CODE_INVALID' }),
    status: 400,
  });
});

test('#operations.act answers a done action as a value, through the capability of its session', async () => {
  const ctx = setupTest();

  const signedIn = await ctx.signIn('code-1');

  const result = await signedIn.client.operations.act({
    operation: 'example.write',
    input: { text: 'Buy milk' },
  });

  expect({ result, acts: ctx.you.acts }).toStrictEqual({
    result: { kind: 'done', actionID: 'action-1', value: { noteID: 'note-1' } },
    acts: [{ operation: 'example.write', input: { text: 'Buy milk' }, presence: null, once: null }],
  });
});

test('#operations.act runs each action on the session that called it', async () => {
  const ctx = setupTest();

  const signedIn = await ctx.signIn('code-1');

  await signedIn.client.operations.act({
    operation: 'example.write',
    input: { text: 'Buy milk' },
  });

  expect(ctx.actedOn).toStrictEqual(['signed-out', signedIn.sessionID]);
});

test('#operations.act answers a feature refusal as a value with its sentence, never as a transport error', async () => {
  const ctx = setupTest();

  const signedIn = await ctx.signIn('code-1');

  const result = await signedIn.client.operations.act({
    operation: 'example.write',
    input: {
      text: 'A note far longer than the stand-in allows',
    },
  });

  expect(result).toStrictEqual({
    kind: 'refused',
    actionID: 'action-1',
    refusal: { code: 'too-long', limit: 40 },
    sentence: 'Keep the note under 40 characters.',
  });
});

test('#operations.act names the action by its session and the client action ID, and a read by nothing', async () => {
  const ctx = setupTest();

  const session = await ctx.signIn('code-1');

  await session.client.operations.act({
    operation: 'example.write',
    input: { text: 'beans' },
    clientActionID: 'press-1',
  });

  await session.client.operations.act({ operation: 'example.write', input: { text: 'peas' } });

  expect(ctx.you.acts.map((act) => act.once)).toStrictEqual([`${session.sessionID}/press-1`, null]);
});

test('#operations.act names two actions by client action IDs that differ only in their spaces', async () => {
  const ctx = setupTest();

  const session = await ctx.signIn('code-1');

  const act = { operation: 'example.write', input: { text: 'beans' } };

  await session.client.operations.act({ ...act, clientActionID: 'press-1' });
  await session.client.operations.act({ ...act, clientActionID: ' press-1' });

  expect(ctx.you.acts.map((sent) => sent.once)).toStrictEqual([
    `${session.sessionID}/press-1`,
    `${session.sessionID}/ press-1`,
  ]);
});

test('#operations.find answers what a press became, and null for a press of another session', async () => {
  const ctx = setupTest();

  const first = await ctx.signIn('code-1');
  const second = await ctx.signIn('code-2');

  const press = { operation: 'example.write', clientActionID: 'press-1' };

  await first.client.operations.act({ ...press, input: { text: 'beans' } });

  const found = await first.client.operations.find(press);
  const missed = await second.client.operations.find(press);

  expect({ found, missed, acts: ctx.you.acts.length }).toStrictEqual({
    found: { kind: 'done', actionID: 'action-1', value: { noteID: 'note-1' } },
    missed: null,
    acts: 1,
  });
});

test("#operations.list lists the operations the session's capability reaches, without the model tool names", async () => {
  const ctx = setupTest();

  const signedIn = await ctx.signIn('code-1');
  const listed = await signedIn.client.operations.list({});

  expect(listed.operations.map((listing) => Object.keys(listing).toSorted())).toStrictEqual([
    ['description', 'effects', 'input', 'operation', 'output', 'refusal'],
    ['description', 'effects', 'input', 'operation', 'output', 'refusal'],
    ['description', 'effects', 'input', 'operation', 'output', 'refusal'],
    ['description', 'effects', 'input', 'operation', 'output', 'refusal'],
    ['description', 'effects', 'input', 'operation', 'output', 'refusal'],
    ['description', 'effects', 'input', 'operation', 'output', 'refusal'],
  ]);
});

test('#operations.act ends the open streams of a session the action revoked, and refuses its later calls', async () => {
  const ctx = setupTest();

  const phone = await ctx.signIn('code-1');
  const laptop = await ctx.signIn('code-2');
  const live = await ctx.follow(phone.client, {});

  await waitFor(() => {
    expect(live.events).toStrictEqual([{ kind: 'opened', headSeq: 0, feedID: 'feed-1' }]);
  });

  await laptop.client.operations.act({
    operation: 'example.revoke',
    input: { sessionID: phone.sessionID },
  });

  await waitFor(() => {
    expect(live.state.error).toMatchObject({ code: 'UNAUTHORIZED' });
  });

  const later = await phone.client.operations.list({}).catch((error: unknown) => error);

  expect(readErrorStatus(later)).toBe(401);
});

test('#operations.act leaves the cookie alone when the session has ended, because the browser can have signed in again', async () => {
  const ctx = setupTest();

  ctx.sessions.issueCode('code-1');

  await ctx.send(`${ctx.baseURL}/rpc/session/enrol`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', [clientHeaderName]: 'test' },
    body: JSON.stringify({
      json: {
        clientActionID: 'enrol-1',
        code: 'code-1',
        deviceName: 'Phone',
        tokenDelivery: 'cookie',
      },
    }),
  });

  const revoked = await ctx.send(`${ctx.baseURL}/rpc/operations/act`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      [clientHeaderName]: 'test',
      cookie: 'nixie_session=token-1',
    },
    body: JSON.stringify({
      json: { operation: 'example.revoke', input: { sessionID: 'session-1' } },
    }),
  });

  expect({ status: revoked.status, cookie: revoked.headers.get('set-cookie') }).toStrictEqual({
    status: 200,
    cookie: null,
  });
});

test('#session.signOut ends the session and its streams, and refuses its later calls', async () => {
  const ctx = setupTest();

  const signedIn = await ctx.signIn('code-1');
  const live = await ctx.follow(signedIn.client, {});

  await waitFor(() => {
    expect(live.events).toStrictEqual([{ kind: 'opened', headSeq: 0, feedID: 'feed-1' }]);
  });

  const signedOut = await signedIn.client.session.signOut({});

  await waitFor(() => {
    expect(live.state.error).toMatchObject({ code: 'UNAUTHORIZED' });
  });

  const later = await signedIn.client.operations.list({}).catch((error: unknown) => error);

  expect({ signedOut, status: readErrorStatus(later) }).toStrictEqual({
    signedOut: { ended: ['Laptop'] },
    status: 401,
  });
});

test('#live.follow ends a stream as soon as a revoke elsewhere ends its session', async () => {
  const ctx = setupTest();

  const signedIn = await ctx.signIn('code-1');
  const live = await ctx.follow(signedIn.client, {});

  await waitFor(() => {
    expect(live.events).toStrictEqual([{ kind: 'opened', headSeq: 0, feedID: 'feed-1' }]);
  });

  ctx.sessions.revoke(signedIn.sessionID);

  await waitFor(() => {
    expect(live.state.error).toMatchObject({ code: 'UNAUTHORIZED' });
  });
});

test('#live.follow sends each event after the head with its clear part, and runs no action', async () => {
  const ctx = setupTest();

  const signedIn = await ctx.signIn('code-1');

  ctx.you.append({
    kind: 'example.written',
    subject: { type: 'example.note', id: 'note-1' },
    clear: {},
  });

  const live = await ctx.follow(signedIn.client, {});

  await waitFor(() => {
    expect(live.events).toStrictEqual([{ kind: 'opened', headSeq: 1, feedID: 'feed-1' }]);
  });

  ctx.you.append({
    kind: 'example.retired',
    subject: { type: 'example.note', id: 'note-1' },
    clear: { reason: 'done' },
  });

  await waitFor(() => {
    expect(live.events).toStrictEqual([
      { kind: 'opened', headSeq: 1, feedID: 'feed-1' },
      {
        kind: 'event',
        event: {
          seq: 2,
          atMs: 1001,
          actorID: 'you',
          eventKind: 'example.retired',
          subject: { type: 'example.note', id: 'note-1' },
          shortID: null,
          references: [],
          clear: { reason: 'done' },
          origin: 'native',
          erased: false,
        },
      },
    ]);
  });

  expect(ctx.you.acts).toStrictEqual([]);
});

test('#live.follow resumes after the last event ID with exactly the events it missed', async () => {
  const ctx = setupTest();

  const signedIn = await ctx.signIn('code-1');

  for (const id of ['note-1', 'note-2', 'note-3']) {
    ctx.you.append({ kind: 'example.written', subject: { type: 'example.note', id }, clear: {} });
  }

  const live = await ctx.follow(signedIn.client, {}, '1');

  await waitFor(() => {
    expect(live.events).toStrictEqual([
      { kind: 'opened', headSeq: 3, feedID: 'feed-1' },
      {
        kind: 'event',
        event: expect.objectContaining({ seq: 2, subject: { type: 'example.note', id: 'note-2' } }),
      },
      {
        kind: 'event',
        event: expect.objectContaining({ seq: 3, subject: { type: 'example.note', id: 'note-3' } }),
      },
    ]);
  });
});

test('#live.follow refuses a cursor past the head of the log with NOT_FOUND', async () => {
  const ctx = setupTest();

  const signedIn = await ctx.signIn('code-1');
  const live = await ctx.follow(signedIn.client, { afterSeq: 9 });

  await waitFor(() => {
    expect(live.state.error).toMatchObject({ code: 'NOT_FOUND' });
  });
});

test('#live.follow sends previews only to a stream that asked, in the order they were written', async () => {
  const ctx = setupTest();

  const signedIn = await ctx.signIn('code-1');
  const asked = await ctx.follow(signedIn.client, { previews: true });
  const quiet = await ctx.follow(signedIn.client, {});

  await waitFor(() => {
    expect([asked.events, quiet.events]).toStrictEqual([
      [{ kind: 'opened', headSeq: 0, feedID: 'feed-1' }],
      [{ kind: 'opened', headSeq: 0, feedID: 'feed-2' }],
    ]);
  });

  ctx.live.writeTurnPreview({ kind: 'turn-started', threadID: 'thread-1', turnID: 'turn-1' });

  ctx.live.writeTurnPreview({
    kind: 'text-delta',
    threadID: 'thread-1',
    turnID: 'turn-1',
    text: 'Six',
  });

  await waitFor(() => {
    expect(asked.events).toStrictEqual([
      { kind: 'opened', headSeq: 0, feedID: 'feed-1' },
      {
        kind: 'preview',
        preview: { kind: 'turn-started', threadID: 'thread-1', turnID: 'turn-1' },
      },
      {
        kind: 'preview',
        preview: { kind: 'text-delta', threadID: 'thread-1', turnID: 'turn-1', text: 'Six' },
      },
    ]);
  });

  expect(quiet.events).toStrictEqual([{ kind: 'opened', headSeq: 0, feedID: 'feed-2' }]);
});

test.each([
  ['an image as itself', 'chart.png', 'image/png'],
  ['any other file as bytes to download', 'page.html', 'application/octet-stream'],
])('#operations.download serves %s', async (_name, fileName, servedType) => {
  const ctx = setupTest();

  const signedIn = await ctx.signIn('code-1');

  const file = await signedIn.client.operations.download({
    operation: 'example.read-file',
    input: { name: fileName },
  });

  expect({ name: file.name, type: file.type, text: await file.text() }).toStrictEqual({
    name: fileName,
    type: servedType,
    text: '<b>bytes</b>',
  });
});

test.each([
  ['a file ID', 'example.save-file', {}],
  ['an unmarked object', 'example.write', { text: 'hi' }],
] as const)('#operations.download refuses %s before acting', async (_, operation, input) => {
  const ctx = setupTest();

  const signedIn = await ctx.signIn('code-1');

  const failure = await signedIn.client.operations
    .download({ operation, input })
    .catch((error: unknown) => error);

  expect({ failure, acts: ctx.you.acts }).toStrictEqual({
    failure: expect.objectContaining({ code: 'NOT_A_FILE' }),
    acts: [],
  });
});

test('#session.enrol refuses a client action ID of only spaces with BAD_REQUEST and 400', async () => {
  const ctx = setupTest();

  ctx.sessions.issueCode('code-1');

  const failure = await ctx
    .buildClient(null)
    .session.enrol({
      clientActionID: '   ',
      code: 'code-1',
      deviceName: 'Tablet',
      tokenDelivery: 'bearer',
    })
    .catch((error: unknown) => error);

  expect({ failure, status: readErrorStatus(failure) }).toStrictEqual({
    failure: expect.objectContaining({ code: 'BAD_REQUEST' }),
    status: 400,
  });
});

test('#session.enrol refuses a client action ID used before with CLIENT_ACTION_ID_REUSED and 409', async () => {
  const ctx = setupTest();

  await ctx.signIn('code-1');

  ctx.sessions.issueCode('code-2');

  const failure = await ctx
    .buildClient(null)
    .session.enrol({
      clientActionID: 'enrol-code-1',
      code: 'code-2',
      deviceName: 'Tablet',
      tokenDelivery: 'bearer',
    })
    .catch((error: unknown) => error);

  expect({ failure, status: readErrorStatus(failure) }).toStrictEqual({
    failure: expect.objectContaining({ code: 'CLIENT_ACTION_ID_REUSED' }),
    status: 409,
  });
});

test('#session.signOut drops the cookie of a browser that signs out', async () => {
  const ctx = setupTest();

  ctx.sessions.issueCode('code-1');

  await ctx.send(`${ctx.baseURL}/rpc/session/enrol`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', [clientHeaderName]: 'test' },
    body: JSON.stringify({
      json: {
        clientActionID: 'enrol-1',
        code: 'code-1',
        deviceName: 'Phone',
        tokenDelivery: 'cookie',
      },
    }),
  });

  const signedOut = await ctx.send(`${ctx.baseURL}/rpc/session/signOut`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      [clientHeaderName]: 'test',
      cookie: 'nixie_session=token-1',
    },
    body: JSON.stringify({ json: {} }),
  });

  expect(signedOut.headers.get('set-cookie')).toBe(
    'nixie_session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0',
  );
});

test('#operations.act asks for a tap, and says whether a passkey can give one', async () => {
  const ctx = setupTest();

  ctx.sessions.removePasskey();

  const signedIn = await ctx.signIn('code-1');

  const answer = await signedIn.client.operations.act({
    operation: 'example.widen',
    input: {},
    clientActionID: 'press-1',
  });

  expect(answer).toStrictEqual({ kind: 'needs-tap', level: 'recent', hasPasskey: false });
});

test('#operations.act runs a press refused for a tap once, under the same ID, when it comes with one', async () => {
  const ctx = setupTest();

  const signedIn = await ctx.signIn('code-1');

  const press = { operation: 'example.widen', input: {}, clientActionID: 'press-1' };

  const first = await signedIn.client.operations.act(press);

  const asked = await signedIn.client.session.askTap({
    purpose: { kind: 'act', operation: 'example.widen', input: {} },
  });

  invariant(asked.kind === 'asked');

  const tap = { evidence: asked.options.challenge };

  const tapped = await signedIn.client.operations.act({ ...press, tap });
  const repeated = await signedIn.client.operations.act({ ...press, tap });

  expect({ first, tapped, repeated }).toStrictEqual({
    first: { kind: 'needs-tap', level: 'recent', hasPasskey: true },
    tapped: { kind: 'done', actionID: 'action-5', value: {} },
    repeated: { kind: 'done', actionID: 'action-5', value: {} },
  });
});

test('#operations.act takes the window of the last tap, in the session that tapped alone', async () => {
  const ctx = setupTest();

  const laptop = await ctx.signIn('code-1');
  const phone = await ctx.signIn('code-2');

  const asked = await laptop.client.session.askTap({
    purpose: { kind: 'act', operation: 'example.widen', input: {} },
  });

  invariant(asked.kind === 'asked');

  await laptop.client.operations.act({
    operation: 'example.widen',
    input: {},
    tap: { evidence: asked.options.challenge },
  });

  const again = await laptop.client.operations.act({ operation: 'example.widen', input: {} });
  const other = await phone.client.operations.act({ operation: 'example.widen', input: {} });

  expect({ again: again.kind, other: other.kind }).toStrictEqual({
    again: 'done',
    other: 'needs-tap',
  });
});

test('#operations.act refuses a tap that was asked for something else, and runs nothing', async () => {
  const ctx = setupTest();

  const signedIn = await ctx.signIn('code-1');

  const asked = await signedIn.client.session.askTap({
    purpose: { kind: 'act', operation: 'example.write', input: { text: 'peas' } },
  });

  invariant(asked.kind === 'asked');

  const answer = await signedIn.client.operations.act({
    operation: 'example.widen',
    input: {},
    tap: { evidence: asked.options.challenge },
  });

  expect({ answer, acts: ctx.you.acts }).toStrictEqual({
    answer: { kind: 'tap-refused', why: 'other-purpose' },
    acts: [],
  });
});

test('#operations.act refuses a failed tap also while a window is open', async () => {
  const ctx = setupTest();

  const signedIn = await ctx.signIn('code-1');

  const asked = await signedIn.client.session.askTap({
    purpose: { kind: 'act', operation: 'example.widen', input: {} },
  });

  invariant(asked.kind === 'asked');

  const tap = { evidence: asked.options.challenge };

  await signedIn.client.operations.act({ operation: 'example.widen', input: {}, tap });

  const again = await signedIn.client.operations.act({
    operation: 'example.widen',
    input: {},
    tap,
  });

  expect(again).toStrictEqual({ kind: 'tap-refused', why: 'unknown-challenge' });
});

test('#operations.download answers NOT_DONE with the result when the action did not finish', async () => {
  const ctx = setupTest();

  const signedIn = await ctx.signIn('code-1');

  const failure = await signedIn.client.operations
    .download({ operation: 'example.read-file', input: { name: 'missing.png' } })
    .catch((error: unknown) => error);

  expect({ failure, status: readErrorStatus(failure) }).toStrictEqual({
    failure: expect.objectContaining({
      code: 'NOT_DONE',
      data: { kind: 'failed', actionID: 'action-4', reason: 'no such file' },
    }),
    status: 409,
  });
});

test('it logs the class of an error that a call did not refuse with, and nothing for a refusal', async () => {
  const ctx = setupTest();

  const signedIn = await ctx.signIn('code-1');

  // Refused, because the operation gives no file.
  await signedIn.client.operations
    .download({ operation: 'example.write', input: {} })
    .catch((error: unknown) => error);

  ctx.failActs('the marrowfat bed flooded');

  const failure = await signedIn.client.operations
    .act({ operation: 'example.write', input: { text: 'hi' } })
    .catch((error: unknown) => error);

  expect({ status: readErrorStatus(failure), lines: ctx.lines }).toStrictEqual({
    status: 500,
    lines: [{ event: 'web.request_failed', error: 'RangeError' }],
  });
});

test('#live.follow logs a session check that fails as the feed opens', async () => {
  const ctx = setupTest();

  const signedIn = await ctx.signIn('code-1');

  ctx.sessions.failOpen(new RangeError('the marrowfat bed flooded'));

  const live = await ctx.follow(signedIn.client, {});

  await waitFor(() => {
    expect(live.state.error).not.toBeNull();
  });

  expect(ctx.lines).toStrictEqual([
    { event: 'web.session_check_failed', step: 'read-session', error: 'RangeError' },
  ]);
});

test('#live.follow logs the class of the error alone when an open feed breaks, and tells the client no more', async () => {
  const ctx = setupTest();

  const signedIn = await ctx.signIn('code-1');

  ctx.failHeadSeq('the marrowfat bed flooded');

  const live = await ctx.follow(signedIn.client, {});

  await waitFor(() => {
    expect(live.state.error).not.toBeNull();
  });

  const told = String(live.state.error);

  expect({ isLeaked: told.includes('marrowfat'), lines: ctx.lines }).toStrictEqual({
    isLeaked: false,
    lines: [{ event: 'web.request_failed', error: 'Error' }],
  });
});

test('#live.follow ends a stream with STOPPED when the host stops, at its next check', async () => {
  const ctx = setupTest();

  const signedIn = await ctx.signIn('code-1');
  const live = await ctx.follow(signedIn.client, {});

  await waitFor(() => {
    expect(live.events).toStrictEqual([{ kind: 'opened', headSeq: 0, feedID: 'feed-1' }]);
  });

  ctx.sessions.stop();
  ctx.clock.advance(60_000);

  await waitFor(() => {
    expect(live.state.error).toMatchObject({ code: 'STOPPED' });
  });
});

test('#live.follow keeps a stream open when its session check fails, and logs the class of the error alone', async () => {
  const ctx = setupTest();

  const signedIn = await ctx.signIn('code-1');
  const live = await ctx.follow(signedIn.client, {});

  await waitFor(() => {
    expect(live.events).toStrictEqual([{ kind: 'opened', headSeq: 0, feedID: 'feed-1' }]);
  });

  ctx.sessions.fail(Object.assign(new Error('disk I/O error'), { code: 'SQLITE_IOERR' }));
  ctx.clock.advance(60_000);

  await waitFor(() => {
    expect({ lines: ctx.lines, error: live.state.error }).toStrictEqual({
      lines: [
        {
          event: 'web.session_check_failed',
          step: 'read-session',
          error: 'Error',
          code: 'SQLITE_IOERR',
        },
      ],
      error: null,
    });
  });
});

test('#live.follow ends with UNAUTHORIZED when the session is revoked right after its check passes, and sends no event', async () => {
  const ctx = setupTest();

  const signedIn = await ctx.signIn('code-1');

  ctx.sessions.revokeAfterNextCheck(signedIn.sessionID);

  const live = await ctx.follow(signedIn.client, {});

  await waitFor(() => {
    expect(live.state.error).toMatchObject({ code: 'UNAUTHORIZED' });
  });

  expect(live.events).toStrictEqual([]);
});

test('it ends each open feed with STOPPED once the transport stops, and each one opened later', async () => {
  const ctx = setupTest();

  const signedIn = await ctx.signIn('code-1');
  const open = await ctx.follow(signedIn.client, {});

  await waitFor(() => {
    expect(open.events).toHaveLength(1);
  });

  ctx.live.previewsFor('watering')({ threadID: 'thread-1', value: 'peas' });
  ctx.transport.stop();

  const late = await ctx.follow(signedIn.client, { afterSeq: 9 });

  await waitFor(() => {
    expect([open.state.error, late.state.error]).toMatchObject([
      { code: 'STOPPED' },
      { code: 'STOPPED' },
    ]);
  });

  expect({ open: open.events.length, late: late.events }).toStrictEqual({ open: 1, late: [] });
});

test('#live.show holds you present, and a feed alone does not', async () => {
  const ctx = setupTest();

  const signedIn = await ctx.signIn('code-1');
  const feed = await ctx.follow(signedIn.client, {});

  await waitFor(() => {
    expect(feed.events).toHaveLength(1);
  });

  const whileOnlyOpen = ctx.live.readLastShownAtMs();

  ctx.clock.advance(500);

  await signedIn.client.live.show({ feedID: 'feed-1', threadID: null });

  expect({ whileOnlyOpen, onceShown: ctx.live.readLastShownAtMs() }).toStrictEqual({
    whileOnlyOpen: null,
    onceShown: 1500,
  });
});

test('#live.show counts a browser as gone once it locks after its feed closed, and keeps the time of another one', async () => {
  const ctx = setupTest();

  const phone = await ctx.signIn('code-1');
  const laptop = await ctx.signIn('code-2');
  const laptopFeed = await ctx.follow(laptop.client, {});

  await waitFor(() => {
    expect(laptopFeed.events).toHaveLength(1);
  });

  await laptop.client.live.show({ feedID: 'feed-1', threadID: null });

  const phoneFeed = await ctx.follow(phone.client, {});

  await waitFor(() => {
    expect(phoneFeed.events).toHaveLength(1);
  });

  ctx.clock.advance(500);

  await phone.client.live.show({ feedID: 'feed-2', threadID: null });
  await phoneFeed.leave();

  const beforeLock = ctx.live.readLastShownAtMs();

  ctx.sessions.lock(phone.sessionID);

  expect({ beforeLock, afterLock: ctx.live.readLastShownAtMs() }).toStrictEqual({
    beforeLock: 1500,
    afterLock: 1000,
  });
});

test('#live.show counts a browser as gone after it is unlocked too, until its page says that it is on screen again', async () => {
  const ctx = setupTest();

  const phone = await ctx.signIn('code-1');
  const feed = await ctx.follow(phone.client, {});

  await waitFor(() => {
    expect(feed.events).toHaveLength(1);
  });

  await phone.client.live.show({ feedID: 'feed-1', threadID: null });
  await feed.leave();

  ctx.sessions.lock(phone.sessionID);

  await waitFor(() => {
    expect(ctx.sessions.countWaits()).toBe(0);
  });

  const unlocked = await ctx.sessions.unlock({
    sessionID: phone.sessionID,
    lockNumber: 1,
    evidence: null,
  });

  expect({
    unlocked: unlocked.kind,
    lastShownAtMs: ctx.live.readLastShownAtMs(),
  }).toStrictEqual({ unlocked: 'open', lastShownAtMs: null });
});

test('#live.show counts a browser as gone once it signs out after its feed closed, and keeps nothing of it', async () => {
  const ctx = setupTest();

  const phone = await ctx.signIn('code-1');
  const feed = await ctx.follow(phone.client, {});

  await waitFor(() => {
    expect(feed.events).toHaveLength(1);
  });

  await phone.client.live.show({ feedID: 'feed-1', threadID: 'thread-1' });
  await feed.leave();

  const beforeEnd = ctx.live.readLastShownAtMs();

  ctx.sessions.revoke(phone.sessionID);

  const afterEnd = ctx.live.readLastShownAtMs();

  await waitFor(() => {
    expect(ctx.sessions.countWaits()).toBe(0);
  });

  expect({ beforeEnd, afterEnd, later: ctx.live.readLastShownAtMs() }).toStrictEqual({
    beforeEnd: 1000,
    afterEnd: null,
    later: null,
  });
});

test.each([
  { path: '/rpc/live/show', status: 200, use: 'open' },
  { path: '/rpc/live/%73how', status: 200, use: 'call' },
  { path: '/rpc/operations/list', status: 200, use: 'call' },
])('it checks the token of a request to $path as $use', async (row) => {
  const ctx = setupTest();

  ctx.sessions.issueCode('code-1', 'app');

  const enrolled = await ctx.buildClient(null).session.enrol({
    clientActionID: 'enrol-code-1',
    code: 'code-1',
    deviceName: 'Laptop',
    tokenDelivery: 'bearer',
  });

  const feed = await ctx.follow(ctx.buildClient(enrolled.token ?? ''), {});

  await waitFor(() => {
    expect(feed.events).toHaveLength(1);
  });

  const check = spyOn(ctx.sessions.sessions, 'check');

  const response = await ctx.send(`${ctx.baseURL}${row.path}`, {
    method: 'POST',
    headers: {
      [clientHeaderName]: 'test',
      authorization: `Bearer ${enrolled.token ?? ''}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ json: { feedID: 'feed-1', threadID: null } }),
  });

  expect({
    status: response.status,
    uses: check.mock.calls.map(([, options]) => options.for),
  }).toStrictEqual({ status: row.status, uses: [row.use] });
});

test('#createHTTPTransport gives up its wait for the lock of a shown page when it stops, and logs nothing', async () => {
  const ctx = setupTest();

  const phone = await ctx.signIn('code-1');
  const feed = await ctx.follow(phone.client, {});

  await waitFor(() => {
    expect(feed.events).toHaveLength(1);
  });

  await phone.client.live.show({ feedID: 'feed-1', threadID: null });
  await feed.leave();

  const whileOpen = ctx.sessions.countWaits();

  ctx.transport.stop();

  await waitFor(() => {
    expect(ctx.sessions.countWaits()).toBe(0);
  });

  expect({ whileOpen, lines: ctx.lines }).toStrictEqual({ whileOpen: 1, lines: [] });
});

test.each([
  { title: 'a feed of another session', feedID: 'feed-1' },
  { title: 'a feed that is not open', feedID: 'feed-9' },
])('#live.show refuses $title with NOT_FOUND, and counts nobody', async (row) => {
  const ctx = setupTest();

  const phone = await ctx.signIn('code-1');
  const laptop = await ctx.signIn('code-2');
  const feed = await ctx.follow(phone.client, {});

  await waitFor(() => {
    expect(feed.events).toHaveLength(1);
  });

  const failure = await laptop.client.live
    .show({ feedID: row.feedID, threadID: 'thread-1' })
    .catch((error: unknown) => error);

  expect({
    failure,
    watching: ctx.live.watchers.read('thread-1'),
    lastShownAtMs: ctx.live.readLastShownAtMs(),
  }).toStrictEqual({
    failure: expect.objectContaining({ code: 'NOT_FOUND' }),
    watching: 0,
    lastShownAtMs: null,
  });
});

test('#createHTTPTransport lists, asks for a tap and follows on the capability of the session that asks', async () => {
  const ctx = setupTest();

  const phone = await ctx.signIn('code-1');
  const laptop = await ctx.signIn('code-2');

  ctx.opened.length = 0;

  await phone.client.operations.list({});

  await laptop.client.session.askTap({
    purpose: { kind: 'act', operation: 'example.write', input: {} },
  });

  const feed = await ctx.follow(phone.client, {});

  await waitFor(() => {
    expect(feed.events).toHaveLength(1);
  });

  expect(ctx.opened).toStrictEqual([phone.sessionID, laptop.sessionID, phone.sessionID]);
});

test('#live.follow ends a stream whose session went unused for too long, at its next check', async () => {
  const ctx = setupTest();

  const signedIn = await ctx.signIn('code-1');
  const live = await ctx.follow(signedIn.client, {});

  await waitFor(() => {
    expect(live.events).toHaveLength(1);
  });

  ctx.sessions.lapse(signedIn.sessionID);
  ctx.clock.advance(60_000);

  await waitFor(() => {
    expect(live.state.error).toMatchObject({ code: 'UNAUTHORIZED' });
  });
});

test('#live.follow signs nobody out when the wait for the end of its session fails', async () => {
  const ctx = setupTest();

  const signedIn = await ctx.signIn('code-1');
  const live = await ctx.follow(signedIn.client, {});

  await waitFor(() => {
    expect(live.events).toHaveLength(1);
  });

  ctx.sessions.failWaits('disk I/O error');

  await waitFor(() => {
    expect(live.state.error).toMatchObject({ code: 'SESSION_LOCKED' });
  });

  expect(ctx.lines).toStrictEqual([{ event: 'web.session_wait_failed', error: 'Error' }]);
});

test('#live.follow gives the session of a screen no feed and no event, with FORBIDDEN', async () => {
  const ctx = setupTest();

  const screen = await ctx.signIn('code-1', 'screen');
  const live = await ctx.follow(screen.client, {});

  await waitFor(() => {
    expect(live.state.error).toMatchObject({ code: 'FORBIDDEN' });
  });

  expect(live.events).toStrictEqual([]);
});

test('#operations.act answers UNAUTHORIZED to an action whose session ended first, and runs nothing', async () => {
  const ctx = setupTest();

  const signedIn = await ctx.signIn('code-1');

  ctx.sessions.revokeAfterNextCheck(signedIn.sessionID);

  const failure = await signedIn.client.operations
    .act({ operation: 'example.write', input: { text: 'Buy milk' } })
    .catch((error: unknown) => error);

  expect({ status: readErrorStatus(failure), acts: ctx.you.acts }).toStrictEqual({
    status: 401,
    acts: [],
  });
});

test('#session.signOut answers UNAUTHORIZED to a session that another device signed out first', async () => {
  const ctx = setupTest();

  const signedIn = await ctx.signIn('code-1');

  ctx.sessions.revokeAfterNextCheck(signedIn.sessionID);

  const failure = await signedIn.client.session.signOut({}).catch((error: unknown) => error);

  expect(readErrorStatus(failure)).toBe(401);
});

test('#session.current names the kind and the actor of a screen', async () => {
  const ctx = setupTest();

  const screen = await ctx.signIn('code-1', 'screen');
  const current = await screen.client.session.current({});

  expect(current).toStrictEqual({
    sessionID: screen.sessionID,
    sessionKind: 'screen',
    deviceName: 'Laptop',
    actor: { id: 'actor-screen', label: 'screen' },
    lock: {
      isLocked: false,
      lockNumber: 0,
      afterMinutes: null,
      locksAtMs: null,
      nowMs: expect.any(Number),
    },
  });
});

test('#session.enrol refuses a live screen session with FORBIDDEN and 403, and leaves the code unused', async () => {
  const ctx = setupTest();

  const screen = await ctx.signIn('code-1', 'screen');

  ctx.sessions.issueCode('code-2');

  const input = {
    clientActionID: 'enrol-2',
    code: 'code-2',
    deviceName: 'Kitchen',
    tokenDelivery: 'bearer',
  } as const;

  const refused = await screen.client.session.enrol(input).catch((error: unknown) => error);
  const enrolled = await ctx.buildClient(null).session.enrol(input);

  expect({ status: readErrorStatus(refused), enrolled }).toStrictEqual({
    status: 403,
    enrolled: { sessionID: 'session-2', token: 'token-2' },
  });
});

test('#session.enrol signs in a screen whose session has ended', async () => {
  const ctx = setupTest();

  const screen = await ctx.signIn('code-1', 'screen');

  ctx.sessions.revoke(screen.sessionID);
  ctx.sessions.issueCode('code-2');

  const enrolled = await screen.client.session.enrol({
    clientActionID: 'enrol-2',
    code: 'code-2',
    deviceName: 'Kitchen',
    tokenDelivery: 'bearer',
  });

  expect(enrolled.sessionID).toBe('session-2');
});

test('it runs what a reader asks on its own capability', async () => {
  const ctx = setupTest();
  const reader = ctx.buildClient('reader-token');

  const result = await reader.operations.act({
    operation: 'example.write',
    input: { text: 'peas' },
  });

  await reader.operations.list({});

  expect({ kind: result.kind, opened: ctx.opened }).toStrictEqual({
    kind: 'done',
    opened: ['reader', 'reader'],
  });
});

test.each<[string, (client: ContractClient) => Promise<unknown>]>([
  [
    'a press',
    (client) =>
      client.operations.act({ operation: 'example.write', input: {}, clientActionID: 'press-1' }),
  ],
  [
    'a tap',
    (client) =>
      client.operations.act({
        operation: 'example.write',
        input: {},
        tap: { evidence: 'tap' },
      }),
  ],
  [
    'a look for a press',
    (client) => client.operations.find({ operation: 'example.write', clientActionID: 'press-1' }),
  ],
  ['the options of a tap', (client) => client.session.askTap({ purpose: { kind: 'add-passkey' } })],
  [
    'the start of a passkey',
    (client) => client.session.beginPasskey({ by: { kind: 'sign-in-code' }, endsOthers: false }),
  ],
  [
    'a passkey',
    (client) =>
      client.session.finishPasskey({ clientActionID: 'press-1', response: {}, label: null }),
  ],
  ['a page it shows', (client) => client.live.show({ feedID: 'feed-1', threadID: null })],
  ['a session of its own', (client) => client.session.current({})],
  ['a sign-out', (client) => client.session.signOut({})],
  [
    'a sign-in',
    (client) =>
      client.session.enrol({
        clientActionID: 'enrol-1',
        code: 'code-1',
        deviceName: 'Laptop',
        tokenDelivery: 'bearer',
      }),
  ],
])('it refuses a reader %s with FORBIDDEN and 403, and runs nothing', async (_what, call) => {
  const ctx = setupTest();

  const failure = await call(ctx.buildClient('reader-token')).catch((error: unknown) => error);

  expect({ failure, status: readErrorStatus(failure), actedOn: ctx.actedOn }).toStrictEqual({
    failure: expect.objectContaining({ code: 'FORBIDDEN' }),
    status: 403,
    actedOn: [],
  });
});

test('#session.askTap refuses a session that is no browser of yours with FORBIDDEN', async () => {
  const ctx = setupTest();

  const screen = await ctx.signIn('code-1', 'screen');

  const failure = await screen.client.session
    .askTap({ purpose: { kind: 'add-passkey' } })
    .catch((error: unknown) => error);

  expect(failure).toMatchObject({ code: 'FORBIDDEN' });
});

test('#live.follow opens no feed for a reader, with FORBIDDEN and 403', async () => {
  const ctx = setupTest();
  const reader = ctx.buildClient('reader-token');

  const failure = await reader.live.follow({}).catch((error: unknown) => error);

  expect({ failure, status: readErrorStatus(failure) }).toStrictEqual({
    failure: expect.objectContaining({ code: 'FORBIDDEN' }),
    status: 403,
  });
});

test('it notes each token it refuses under the session it was of, and none for a live one', async () => {
  const ctx = setupTest();

  const signedIn = await ctx.signIn('code-1');

  await signedIn.client.operations.list({});

  ctx.sessions.revoke(signedIn.sessionID);

  await signedIn.client.operations.list({}).catch((error: unknown) => error);

  await ctx
    .buildClient('token-never')
    .operations.list({})
    .catch((error: unknown) => error);

  expect(ctx.sessions.refusals).toStrictEqual([signedIn.sessionID, null]);
});

test('it refuses a token with 401 when the refusal can not be noted, and logs the class of the error alone', async () => {
  const ctx = setupTest();

  ctx.failRefusals('disk I/O error');

  const failure = await ctx
    .buildClient('token-never')
    .operations.list({})
    .catch((error: unknown) => error);

  expect({ status: readErrorStatus(failure), lines: ctx.lines }).toStrictEqual({
    status: 401,
    lines: [{ event: 'web.refusal_not_recorded', error: 'Error' }],
  });
});

test('it serves a page by its frame ticket with no session and no client header', async () => {
  const ctx = setupTest();

  const response = await ctx.transport.answerRequest(
    new Request('http://nixie.test/rpc/pages/beds/ticket-1'),
  );

  const body = await response.text();

  expect([response.status, body]).toStrictEqual([200, '<p>north bed</p>']);
});

test('it answers 404 for a frame ticket that nobody issued', async () => {
  const ctx = setupTest();

  const response = await ctx.transport.answerRequest(
    new Request('http://nixie.test/rpc/pages/beds/ticket-2'),
  );

  const body = await response.text();

  expect([response.status, body]).toStrictEqual([404, 'not found']);
});

test.each(
  Object.keys(procedureCalls).filter(
    (name) => !['session.current', 'session.signOut', 'session.unlock'].includes(name),
  ),
)(
  'it answers %s of a locked browser with SESSION_LOCKED and 423, and runs nothing',
  async (name) => {
    const ctx = setupTest();

    const signedIn = await ctx.signIn('code-1');

    ctx.sessions.issueCode('code-9');
    ctx.sessions.lock(signedIn.sessionID);

    const acted = ctx.actedOn.length;

    const failure = await procedureCalls[name]?.(signedIn.client).catch((error: unknown) => error);

    expect({
      failure,
      status: readErrorStatus(failure),
      acted: ctx.actedOn.length - acted,
    }).toStrictEqual({
      failure: expect.objectContaining({ code: 'SESSION_LOCKED' }),
      status: 423,
      acted: 0,
    });
  },
);

test.each(Object.keys(procedureCalls).filter((name) => name !== 'session.enrol'))(
  'it answers %s of somebody signed out with UNAUTHORIZED and 401, and runs nothing',
  async (name) => {
    const ctx = setupTest();
    const client = ctx.buildClient(null);

    const failure = await procedureCalls[name]?.(client).catch((error: unknown) => error);

    expect({
      failure,
      status: readErrorStatus(failure),
      actedOn: ctx.actedOn,
      opened: ctx.opened,
    }).toStrictEqual({
      failure: expect.objectContaining({ code: 'UNAUTHORIZED' }),
      status: 401,
      actedOn: [],
      opened: [],
    });
  },
);

test('it tells somebody signed out nothing about the input they sent', async () => {
  const ctx = setupTest();

  const failure = await ctx
    .buildClient(null)
    .session.unlock({ lockNumber: 1.5, evidence: null })
    .catch((error: unknown) => error);

  expect(failure).toMatchObject({ code: 'UNAUTHORIZED' });
});

test('it refuses private reads on the locked session and leaves another session open', async () => {
  const ctx = setupTest();

  const laptop = await ctx.signIn('code-1');
  const phone = await ctx.signIn('code-2');

  const act = { operation: 'example.write', input: { text: 'hi' } };

  ctx.sessions.lock(laptop.sessionID);

  const refused = await laptop.client.operations.act(act).catch((error: unknown) => error);
  const done = await phone.client.operations.act(act);

  expect({ refused: readErrorStatus(refused), done: done.kind }).toStrictEqual({
    refused: 423,
    done: 'done',
  });
});

test('#session.current tells a locked browser how its lock stands', async () => {
  const ctx = setupTest();

  const signedIn = await ctx.signIn('code-1');

  ctx.sessions.lock(signedIn.sessionID);

  const current = await signedIn.client.session.current({});

  expect(current).toMatchObject({
    deviceName: null,
    lock: { isLocked: true, lockNumber: 1 },
  });
});

test('it opens a locked browser with a tap asked for that lock', async () => {
  const ctx = setupTest();

  const signedIn = await ctx.signIn('code-1');

  ctx.sessions.lock(signedIn.sessionID);

  const asked = await signedIn.client.session.askTap({
    purpose: { kind: 'unlock', lockNumber: 1 },
  });

  const opened = await signedIn.client.session.unlock({ lockNumber: 1, evidence: 'challenge-1' });
  const listed = await signedIn.client.operations.list({});

  expect({
    asked: asked.kind,
    opened,
    isListed: listed.operations.length > 0,
  }).toMatchObject({
    asked: 'asked',
    opened: { kind: 'open', lock: { isLocked: false, lockNumber: 2 } },
    isListed: true,
  });
});

test('#session.unlock answers an unlock of an older lock with the lock as it is', async () => {
  const ctx = setupTest();

  const signedIn = await ctx.signIn('code-1');

  ctx.sessions.lock(signedIn.sessionID);
  ctx.sessions.lock(signedIn.sessionID);

  const refused = await signedIn.client.session.unlock({ lockNumber: 1, evidence: 'challenge-1' });

  expect(refused).toMatchObject({
    kind: 'refused',
    why: 'newer-lock',
    lock: { isLocked: true, lockNumber: 2 },
  });
});

test('#session.recordInput gives the next deadline', async () => {
  const ctx = setupTest();

  const signedIn = await ctx.signIn('code-1');
  const recorded = await signedIn.client.session.recordInput({ lockNumber: 0 });

  expect(recorded).toStrictEqual({ locksAtMs: 61_000 });
});

test('#session.recordInput gives null for a lock that is not the current one', async () => {
  const ctx = setupTest();

  const signedIn = await ctx.signIn('code-1');
  const recorded = await signedIn.client.session.recordInput({ lockNumber: 7 });

  expect(recorded).toBeNull();
});

test('it lets a locked browser sign out', async () => {
  const ctx = setupTest();

  const signedIn = await ctx.signIn('code-1');

  ctx.sessions.lock(signedIn.sessionID);

  const signedOut = await signedIn.client.session.signOut({});

  expect(signedOut).toStrictEqual({ ended: ['Laptop'] });
});

test('#operations.act runs what a browser may still do after an idle lock, and not after a lock you press', async () => {
  const ctx = setupTest();

  const signedIn = await ctx.signIn('code-1');

  const act = { operation: 'example.write', input: { text: 'hi' } };

  ctx.sessions.allowWhileLocked('example.write', 'idle');
  ctx.sessions.lock(signedIn.sessionID, 'idle');

  const idle = await signedIn.client.operations.act(act);

  ctx.sessions.lock(signedIn.sessionID, 'by-user');

  const pressed = await signedIn.client.operations.act(act).catch((error: unknown) => error);

  expect({ idle: idle.kind, pressed: readErrorStatus(pressed) }).toStrictEqual({
    idle: 'done',
    pressed: 423,
  });
});

test('#operations.act answers SESSION_LOCKED to an action whose browser was locked on the way, and keeps its press free', async () => {
  const ctx = setupTest();

  const signedIn = await ctx.signIn('code-1');

  const press = {
    operation: 'example.write',
    input: { text: 'hi' },
    clientActionID: 'press-1',
  };

  ctx.sessions.lockAfterNextCheck(signedIn.sessionID);

  const locked = await signedIn.client.operations.act(press).catch((error: unknown) => error);

  await signedIn.client.session.unlock({ lockNumber: 1, evidence: 'challenge-1' });

  const opened = await signedIn.client.operations.act(press);

  expect({
    locked: readErrorStatus(locked),
    opened: opened.kind,
    acts: ctx.you.acts.length,
  }).toStrictEqual({ locked: 423, opened: 'done', acts: 1 });
});

test('#operations.act keeps the result of an action from a browser that locked while it ran, until it is open', async () => {
  const ctx = setupTest();

  const signedIn = await ctx.signIn('code-1');

  const press = {
    operation: 'example.lock',
    input: { sessionID: signedIn.sessionID },
    clientActionID: 'press-1',
  };

  const locked = await signedIn.client.operations.act(press).catch((error: unknown) => error);

  await signedIn.client.session.unlock({ lockNumber: 0, evidence: 'challenge-1' });

  const opened = await signedIn.client.operations.act(press);

  expect({
    locked: readErrorStatus(locked),
    opened,
    acts: ctx.you.acts.length,
  }).toMatchObject({
    locked: 423,
    opened: { kind: 'done', value: { text: 'the seeds are in the shed' } },
    acts: 1,
  });
});

test('#operations.find gives nothing to a browser that locked while it looked', async () => {
  const ctx = setupTest();

  const signedIn = await ctx.signIn('code-1');

  const press = { operation: 'example.write', clientActionID: 'press-1' };

  await signedIn.client.operations.act({ ...press, input: { text: 'hi' } });

  ctx.sessions.lockAfterNextCheck(signedIn.sessionID);

  const refused = await signedIn.client.operations.find(press).catch((error: unknown) => error);

  expect(readErrorStatus(refused)).toBe(423);
});

test('it closes a private stream at the idle deadline', async () => {
  const ctx = setupTest();

  const signedIn = await ctx.signIn('code-1');
  const live = await ctx.follow(signedIn.client, {});

  await waitFor(() => {
    expect(live.events).toHaveLength(1);
  });

  ctx.sessions.lock(signedIn.sessionID, 'idle');

  ctx.you.append({
    kind: 'example.written',
    subject: { type: 'example.note', id: 'note-1' },
    clear: {},
  });

  await waitFor(() => {
    expect(live.state.error).toMatchObject({ code: 'SESSION_LOCKED' });
  });

  expect(live.events).toHaveLength(1);
});

test('#live.follow sends no event to a browser that was locked right after its check', async () => {
  const ctx = setupTest();

  const signedIn = await ctx.signIn('code-1');

  ctx.sessions.lockAfterNextCheck(signedIn.sessionID);

  const live = await ctx.follow(signedIn.client, {});

  await waitFor(() => {
    expect(live.state.error).toMatchObject({ code: 'SESSION_LOCKED' });
  });

  expect(live.events).toStrictEqual([]);
});

test('#live.follow ends a stream whose lock nothing told it of, at its next check', async () => {
  const ctx = setupTest();

  const signedIn = await ctx.signIn('code-1');
  const live = await ctx.follow(signedIn.client, {});

  await waitFor(() => {
    expect(live.events).toHaveLength(1);
  });

  ctx.sessions.lockQuietly(signedIn.sessionID);
  ctx.clock.advance(60_000);

  await waitFor(() => {
    expect(live.state.error).toMatchObject({ code: 'SESSION_LOCKED' });
  });
});

test('it sends a return from an outside sign-in on to the page that finishes it, with no session and no client header', async () => {
  const ctx = setupTest();

  const response = await ctx.send(`${ctx.baseURL}/sign-in/return?state=s1&code=c1`, {});

  expect({
    status: response.status,
    location: response.headers.get('location'),
    returns: ctx.returns,
    lines: ctx.lines,
  }).toStrictEqual({
    status: 303,
    location: '/sign-in/finish#state=s1&code=c1',
    returns: [],
    lines: [],
  });
});

test.each(['app', 'screen'])(
  '#session.finishSignIn finishes a sign-in as the session of the %s that asks',
  async (sessionKind) => {
    const ctx = setupTest();

    const device = await ctx.signIn('code-1', sessionKind);

    const finished = await device.client.session.finishSignIn({
      state: 's1',
      code: 'c1',
      error: null,
      issuer: 'https://accounts.test',
    });

    expect({ finished, returns: ctx.returns }).toStrictEqual({
      finished: { kind: 'finished', to: '/garden' },
      returns: [
        {
          sessionID: device.sessionID,
          state: 's1',
          code: 'c1',
          error: null,
          issuer: 'https://accounts.test',
        },
      ],
    });
  },
);

test('#session.finishSignIn answers SESSION_LOCKED to a locked browser, and passes nothing on', async () => {
  const ctx = setupTest();

  const device = await ctx.signIn('code-1');

  ctx.sessions.lock(device.sessionID);

  const failure = await device.client.session
    .finishSignIn({ state: 's1', code: 'c1', error: null, issuer: null })
    .catch((error: unknown) => error);

  expect({ failure, returns: ctx.returns }).toStrictEqual({
    failure: expect.objectContaining({ code: 'SESSION_LOCKED' }),
    returns: [],
  });
});
