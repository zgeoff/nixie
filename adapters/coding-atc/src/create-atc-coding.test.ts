import { expect, onTestFinished, test } from 'bun:test';
import { PlaceRefusedError, sealedSecretMark } from '@heynixie/kernel';
import type { NetworkRequest } from '@heynixie/kernel';
import { waitFor } from '@zgeoff/testing';
import { createATCCoding } from './create-atc-coding.ts';
import { startFakeATCGateway } from './test-utils/index.ts';
import type { ServiceLine } from './types.ts';

function setupTest() {
  const clock = { atMs: 1_800_000_000_000 };
  const now = () => clock.atMs;
  const gateway = startFakeATCGateway({ token: 'pear-pear-pear', now });

  onTestFinished(() => gateway.stop());

  const requests: { readonly url: string; readonly init: NetworkRequest | undefined }[] = [];

  const work = new AbortController();

  const key = { [sealedSecretMark]: true } as const;

  // As the network does, it puts the key where the seal stands for it.
  const line: ServiceLine = {
    url: gateway.url,
    key,
    signal: work.signal,
    network: {
      fetch: (url, init) => {
        requests.push({ url, init });

        const headers = new Headers(init?.headers);

        headers.set('authorization', 'Bearer pear-pear-pear');

        return fetch(url, {
          method: init?.method ?? 'GET',
          headers,
          body: init?.body ?? null,
          signal: init?.signal ?? null,
        });
      },
    },
  };

  return {
    gateway,
    clock,
    requests,
    work,
    line,
    service: createATCCoding({ clock: { now } }),
    listProcedures: () => gateway.calls.map((call) => call.procedure),
    brief: {
      name: 'Fix the gate',
      prompt: 'Make the gate close.',
      repo: { url: 'https://code.example/garden/gate.git', ref: 'main' },
      target: 'cloud/bench',
      agent: 'coder',
      model: null,
    },
  };
}

test('it reads a permission menu over the pinned gateway contract', async () => {
  const ctx = setupTest();

  const session = ctx.gateway.addSession({
    id: 'cloud.3f9a1c2e.a',
    state: 'blocked',
    menu: {
      text: 'May I check the latch?',
      menuToken: 'latch-1',
      options: [{ option: 1, printed: 2, label: 'Check once', checked: null, highlighted: true }],
    },
  });

  const result = await ctx.service.readMenu(ctx.line, session.id);

  expect(result).toStrictEqual({
    kind: 'ok',
    value: {
      text: 'May I check the latch?',
      token: 'latch-1',
      options: [{ number: 1, label: 'Check once', isTicked: null, isPicked: true }],
    },
  });
});

test.each([
  {
    choice: { option: 1, label: 'Check once' },
    gatewayArgs: { option: 1, label: 'Check once' },
    pressed: '1',
  },
  { choice: { isDismissed: true } as const, gatewayArgs: { key: 'escape' }, pressed: 'escape' },
])('it sends a token-bound menu press of $pressed to the gateway', async (row) => {
  const ctx = setupTest();

  const session = ctx.gateway.addSession({
    id: 'cloud.3f9a1c2e.a',
    state: 'blocked',
    menu: {
      text: 'May I check the latch?',
      menuToken: 'latch-1',
      options: [{ option: 1, label: 'Check once', checked: null, highlighted: true }],
    },
  });

  const result = await ctx.service.choose(ctx.line, session.id, {
    token: 'latch-1',
    ...row.choice,
  });

  expect({ result, calls: ctx.gateway.calls, state: session.state }).toStrictEqual({
    result: { kind: 'ok', value: { pressed: row.pressed, menu: null } },
    calls: [
      {
        procedure: 'session.choose',
        args: { session: session.id, menuToken: 'latch-1', ...row.gatewayArgs },
      },
    ],
    state: 'working',
  });
});

test('it starts a session with the brief, the machine and the key', async () => {
  const ctx = setupTest();

  const reply = await ctx.service.start(ctx.line, ctx.brief, 'start-1');

  expect({ reply, calls: ctx.gateway.calls }).toStrictEqual({
    reply: {
      kind: 'ok',
      value: { sessionID: expect.stringMatching(/^cloud\.3f9a1c2e\./u), state: 'running' },
    },
    calls: [
      {
        procedure: 'session.spawn',
        args: {
          name: 'Fix the gate',
          prompt: 'Make the gate close.',
          agent: 'coder',
          daemon: 'cloud',
          target: 'bench',
          workspace: { kind: 'git', url: 'https://code.example/garden/gate.git', ref: 'main' },
          trustClonedWorkspace: true,
          idempotencyKey: 'start-1',
        },
      },
    ],
  });
});

test('it sends each call over the network of its work, with the sealed key and no header of its own', async () => {
  const ctx = setupTest();

  await ctx.service.readCursor(ctx.line);

  const headers = new Headers(ctx.requests[0]?.init?.headers);

  expect({
    paths: ctx.requests.map((request) => new URL(request.url).pathname),
    isSealed: ctx.requests[0]?.init?.secret === ctx.line.key,
    authorization: headers.get('authorization'),
  }).toStrictEqual({ paths: ['/rpc/events/read'], isSealed: true, authorization: null });
});

test('it starts one session for a key that comes again', async () => {
  const ctx = setupTest();

  const first = await ctx.service.start(ctx.line, ctx.brief, 'start-1');
  const again = await ctx.service.start(ctx.line, ctx.brief, 'start-1');

  expect({ again, sessions: ctx.gateway.sessions.size }).toStrictEqual({
    again: first,
    sessions: 1,
  });
});

test('it refuses a start whose machine names no daemon, and sends nothing', async () => {
  const ctx = setupTest();

  const reply = await ctx.service.start(ctx.line, { ...ctx.brief, target: 'bench' }, 'start-1');

  expect({ reply, calls: ctx.gateway.calls }).toStrictEqual({
    reply: {
      kind: 'refused',
      canClear: false,
      reason: 'write its machine as daemon/target, such as studio/default',
    },
    calls: [],
  });
});

test.each([
  { code: 'daemon_unavailable', reply: { kind: 'unknown', reason: 'daemon_unavailable' } },
  { code: 'bad_args', reply: { kind: 'refused', canClear: false, reason: 'bad_args' } },
])('it gives $reply.kind to a start that the gateway answers with $code', async (row) => {
  const ctx = setupTest();

  ctx.gateway.failNext('session.spawn', { kind: 'code', code: row.code });

  const reply = await ctx.service.start(ctx.line, ctx.brief, 'start-1');

  expect(reply).toStrictEqual(row.reply);
});

test('it lists the sessions of the given machines alone', async () => {
  const ctx = setupTest();

  ctx.gateway.addSession({ id: 'cloud.3f9a1c2e.a', name: 'Paint the shed', state: 'blocked' });
  ctx.gateway.addSession({ id: 'laptop.77aa00bb.b', daemon: 'laptop', targetID: 'local' });

  const reply = await ctx.service.list(ctx.line, ['cloud/cloud']);

  expect(reply).toStrictEqual({
    kind: 'ok',
    value: [
      {
        sessionID: 'cloud.3f9a1c2e.a',
        target: 'cloud/cloud',
        name: 'Paint the shed',
        folder: '/work/cloud.3f9a1c2e.a',
        state: 'waiting',
      },
    ],
  });
});

test.each([
  { state: 'down', canClear: true },
  { state: 'unauthorized', canClear: false },
  { state: 'missing', canClear: false },
] as const)('it refuses a list that is empty because its daemon is $state', async (row) => {
  const ctx = setupTest();

  ctx.gateway.setDaemonState(row.state);

  const reply = await ctx.service.list(ctx.line, ['cloud/cloud']);

  expect(reply).toStrictEqual({
    kind: 'refused',
    canClear: row.canClear,
    reason: `daemon_${row.state}`,
  });
});

test.each([
  { state: 'up', reply: { kind: 'ok', value: [] } },
  { state: 'down', reply: { kind: 'refused', canClear: true, reason: 'daemon_down' } },
] as const)(
  'it lists by the machine that names a target when another names none, while its daemon is $state',
  async (row) => {
    const ctx = setupTest();

    ctx.gateway.setDaemonState(row.state);

    const reply = await ctx.service.list(ctx.line, ['cloud/cloud', 'studio']);

    expect(reply).toStrictEqual(row.reply);
  },
);

test('it refuses a list when no machine names a target', async () => {
  const ctx = setupTest();

  const reply = await ctx.service.list(ctx.line, ['cloud']);

  expect(reply).toStrictEqual({
    kind: 'refused',
    canClear: false,
    reason: 'write its machine as daemon/target, such as studio/default',
  });
});

test('it reads what a session waits for, its last reply, its prompt and its newest turns', async () => {
  const ctx = setupTest();

  ctx.gateway.addSession({
    id: 'cloud.3f9a1c2e.a',
    name: 'Fix the gate',
    state: 'blocked',
    pending: 'Oak or pine?',
    result: 'The hinge is on.',
    prompt: 'Make the gate close.',
    rows: [
      { role: 'user', text: 'one' },
      { role: 'assistant', text: 'first' },
      { role: 'user', text: 'two' },
      { role: 'assistant', text: 'reading', tools: [{ name: 'Read', input: 'gate.ts' }] },
      { role: 'assistant', text: 'done' },
    ],
  });

  const reply = await ctx.service.read(ctx.line, 'cloud.3f9a1c2e.a', { prompt: true, turns: 1 });

  expect(reply).toStrictEqual({
    kind: 'ok',
    value: {
      target: 'cloud/cloud',
      name: 'Fix the gate',
      state: 'waiting',
      question: 'Oak or pine?',
      lastReply: 'The hinge is on.',
      prompt: 'Make the gate close.',
      turns: [{ user: 'two', assistant: 'reading\n\ndone', tools: ['Read: gate.ts'] }],
    },
  });
});

test('it reads a transcript of several pages, and none when no turn is asked for', async () => {
  const ctx = setupTest();

  const rows = Array.from({ length: 450 }, (_unused, index) => ({
    role: index % 2 === 0 ? ('user' as const) : ('assistant' as const),
    text: `row ${String(index)}`,
  }));

  ctx.gateway.addSession({ id: 'cloud.3f9a1c2e.a', rows });

  const none = await ctx.service.read(ctx.line, 'cloud.3f9a1c2e.a', { prompt: false, turns: 0 });
  const one = await ctx.service.read(ctx.line, 'cloud.3f9a1c2e.a', { prompt: false, turns: 1 });

  const facts = {
    target: 'cloud/cloud',
    name: 'cloud.3f9a1c2e.a',
    state: 'running' as const,
    question: null,
    lastReply: null,
    prompt: null,
  };

  expect({ none, one, procedures: ctx.listProcedures() }).toStrictEqual({
    none: { kind: 'ok', value: { ...facts, turns: [] } },
    one: {
      kind: 'ok',
      value: { ...facts, turns: [{ user: 'row 448', assistant: 'row 449', tools: [] }] },
    },
    procedures: ['session.get', 'session.get', 'session.read', 'session.read', 'session.read'],
  });
});

test('it gives no turns for an agent that keeps no transcript', async () => {
  const ctx = setupTest();

  ctx.gateway.addSession({ id: 'cloud.3f9a1c2e.a', hasTranscript: false });

  const reply = await ctx.service.read(ctx.line, 'cloud.3f9a1c2e.a', { prompt: false, turns: 2 });

  expect(reply).toStrictEqual({
    kind: 'ok',
    value: {
      target: 'cloud/cloud',
      name: 'cloud.3f9a1c2e.a',
      state: 'running',
      question: null,
      lastReply: null,
      prompt: null,
      turns: null,
    },
  });
});

test('it says that a session is missing', async () => {
  const ctx = setupTest();

  const reply = await ctx.service.read(ctx.line, 'cloud.3f9a1c2e.a', { prompt: false, turns: 0 });

  expect(reply).toStrictEqual({ kind: 'missing' });
});

test('it types a steer into the session', async () => {
  const ctx = setupTest();

  ctx.gateway.addSession({ id: 'cloud.3f9a1c2e.a' });

  const reply = await ctx.service.steer(ctx.line, 'cloud.3f9a1c2e.a', 'Use oak.');

  expect({ reply, calls: ctx.gateway.calls }).toStrictEqual({
    reply: { kind: 'ok', value: null },
    calls: [
      { procedure: 'session.submit', args: { session: 'cloud.3f9a1c2e.a', text: 'Use oak.' } },
    ],
  });
});

test('it gives the unknown outcome to a steer that a proxy answers with an error', async () => {
  const ctx = setupTest();

  ctx.gateway.addSession({ id: 'cloud.3f9a1c2e.a' });
  ctx.gateway.failNext('session.submit', { kind: 'http', status: 500 });

  const reply = await ctx.service.steer(ctx.line, 'cloud.3f9a1c2e.a', 'Use oak.');

  expect(reply).toStrictEqual({ kind: 'unknown', reason: 'gateway_failed' });
});

test('it sends one message for a key that comes again', async () => {
  const ctx = setupTest();

  ctx.gateway.addSession({ id: 'cloud.3f9a1c2e.a' });

  const first = await ctx.service.message(ctx.line, 'cloud.3f9a1c2e.a', 'How far?', 'message-1');
  const again = await ctx.service.message(ctx.line, 'cloud.3f9a1c2e.a', 'How far?', 'message-1');

  expect({ first, again }).toStrictEqual({
    first: { kind: 'ok', value: { messageRef: 'm1' } },
    again: { kind: 'ok', value: { messageRef: 'm1' } },
  });
});

test.each([
  { when: 'in its first minute', ageMs: 5000, canClear: true },
  { when: 'after its first minute', ageMs: 120_000, canClear: false },
])('it says whether a message to a session $when may go later', async (row) => {
  const ctx = setupTest();

  ctx.gateway.addSession({ id: 'cloud.3f9a1c2e.a', createdAt: ctx.clock.atMs - row.ageMs });
  ctx.gateway.failNext('session.message', { kind: 'code', code: 'unsupported' });

  const reply = await ctx.service.message(ctx.line, 'cloud.3f9a1c2e.a', 'How far?', 'message-1');

  expect(reply).toStrictEqual({ kind: 'refused', canClear: row.canClear, reason: 'unsupported' });
});

test('it stops a session', async () => {
  const ctx = setupTest();

  ctx.gateway.addSession({ id: 'cloud.3f9a1c2e.a' });

  const reply = await ctx.service.stop(ctx.line, 'cloud.3f9a1c2e.a');

  expect({ reply, state: ctx.gateway.sessions.get('cloud.3f9a1c2e.a')?.state }).toStrictEqual({
    reply: { kind: 'ok', value: null },
    state: 'exited',
  });
});

test('it reads notes and answers in full, and names each other event as a touch', async () => {
  const ctx = setupTest();
  const session = 'cloud.3f9a1c2e.a';

  ctx.gateway.emit(
    { session, kind: 'note', at: 1, detail: 'The', label: 'blocked', text: 'The hinge is gone.' },
    { session, kind: 'message-answered', at: 2, detail: 'Pi', message: 'm1', text: 'Pine.' },
    { session, kind: 'message-unanswered', at: 3, detail: 'it ended', message: 'm2' },
    { session, kind: 'done', at: 4, detail: null },
    { session, kind: 'note', at: 5, detail: 'x', label: 'chatter', text: 'x' },
    { session: '', kind: 'daemon-restarted', at: 6, detail: null },
  );

  const reply = await ctx.service.readEvents(ctx.line, { cursor: 'g0', waitMs: 0 });

  expect(reply).toStrictEqual({
    kind: 'ok',
    value: {
      cursor: 'g6',
      events: [
        {
          key: 'cloud.3f9a1c2e|d1',
          sessionID: session,
          atMs: 1,
          kind: 'note',
          label: 'blocked',
          text: 'The hinge is gone.',
        },
        {
          key: 'cloud.3f9a1c2e|d2',
          sessionID: session,
          atMs: 2,
          kind: 'answered',
          messageRef: 'm1',
          text: 'Pine.',
        },
        {
          key: 'cloud.3f9a1c2e|d3',
          sessionID: session,
          atMs: 3,
          kind: 'unanswered',
          messageRef: 'm2',
          text: 'it ended',
        },
        { key: 'cloud.3f9a1c2e|d4', sessionID: session, atMs: 4, kind: 'touched' },
        { key: 'cloud.3f9a1c2e|d5', sessionID: session, atMs: 5, kind: 'touched' },
      ],
    },
  });
});

test.each([
  { title: 'an incomplete answer', fields: { complete: false } },
  { title: 'an answer whose text it cannot read', fields: { textError: 'timeout' } },
])('it ends the preview of $title with a line that says so', async (row) => {
  const ctx = setupTest();

  ctx.gateway.emit({
    session: 'cloud.3f9a1c2e.a',
    kind: 'message-answered',
    at: 1,
    detail: 'The first words',
    message: 'm1',
    ...row.fields,
  });

  const reply = await ctx.service.readEvents(ctx.line, { cursor: 'g0', waitMs: 0 });

  expect(reply).toStrictEqual({
    kind: 'ok',
    value: {
      cursor: 'g1',
      events: [
        {
          key: 'cloud.3f9a1c2e|d1',
          sessionID: 'cloud.3f9a1c2e.a',
          atMs: 1,
          kind: 'answered',
          messageRef: 'm1',
          text: 'The first words\n[the coding service cut this text]',
        },
      ],
    },
  });
});

test('it reads on past a page that names no session', async () => {
  const ctx = setupTest();

  for (let index = 0; index < 205; index += 1) {
    ctx.gateway.emit({ session: '', kind: 'other', at: 1, detail: null });
  }

  ctx.gateway.emit({ session: 'cloud.3f9a1c2e.a', kind: 'done', at: 2, detail: null });

  const reply = await ctx.service.readEvents(ctx.line, { cursor: 'g0', waitMs: 0 });

  expect(reply).toStrictEqual({
    kind: 'ok',
    value: {
      cursor: 'g206',
      events: [
        { key: 'cloud.3f9a1c2e|d206', sessionID: 'cloud.3f9a1c2e.a', atMs: 2, kind: 'touched' },
      ],
    },
  });
});

test('it waits for the next event, and gives an empty page when none comes', async () => {
  const ctx = setupTest();
  const reading = ctx.service.readEvents(ctx.line, { cursor: 'g0', waitMs: 20_000 });

  ctx.gateway.emit({ session: 'cloud.3f9a1c2e.a', kind: 'done', at: 2, detail: null });

  const first = await reading;
  const next = await ctx.service.readEvents(ctx.line, { cursor: 'g1', waitMs: 20 });

  expect({ first, next }).toStrictEqual({
    first: {
      kind: 'ok',
      value: {
        cursor: 'g1',
        events: [
          { key: 'cloud.3f9a1c2e|d1', sessionID: 'cloud.3f9a1c2e.a', atMs: 2, kind: 'touched' },
        ],
      },
    },
    next: { kind: 'ok', value: { cursor: 'g1', events: [] } },
  });
});

test('it gives no page when the key is refused while a note is read', async () => {
  const ctx = setupTest();

  ctx.gateway.failNext('note.get', { kind: 'http', status: 401 });

  ctx.gateway.emit({
    session: 'cloud.3f9a1c2e.a',
    kind: 'note',
    at: 1,
    detail: 'The',
    label: 'blocked',
  });

  const reply = await ctx.service.readEvents(ctx.line, { cursor: 'g0', waitMs: 0 });

  expect(reply).toStrictEqual({ kind: 'key-refused', reason: 'it does not take this key' });
});

test('it takes the end of the trail as the newest place, past the events that one page left out', async () => {
  const ctx = setupTest();
  const asked: unknown[] = [];
  const rest = { events: [], unavailable: [], started: [], truncated: [] };

  const pages = [
    { ...rest, cursor: 'behind', more: true },
    { ...rest, cursor: 'newest', more: false },
  ];

  const line: ServiceLine = {
    ...ctx.line,
    network: {
      fetch: (_url, init) => {
        asked.push(init?.body);

        return Promise.resolve(Response.json({ json: pages[asked.length - 1] }));
      },
    },
  };

  const reply = await ctx.service.readCursor(line);

  expect({ reply, asked }).toStrictEqual({
    reply: { kind: 'ok', value: 'newest' },
    asked: ['{"json":{"limit":200}}', '{"json":{"cursor":"behind","limit":200}}'],
  });
});

test('it gives no page when its work ends while a note is read', async () => {
  const ctx = setupTest();

  ctx.gateway.failNext('note.get', { kind: 'hang' });

  ctx.gateway.emit({
    session: 'cloud.3f9a1c2e.a',
    kind: 'note',
    at: 1,
    detail: 'The',
    label: 'blocked',
  });

  const reading = ctx.service.readEvents(ctx.line, { cursor: 'g0', waitMs: 0 });

  await waitFor(() => {
    expect(ctx.listProcedures()).toContain('note.get');
  });

  ctx.work.abort();

  await expect(reading).rejects.toThrow();
});

test('it tells a key that the gateway refuses from every other refusal', async () => {
  const ctx = setupTest();

  ctx.gateway.setTokenTaken(false);

  const reply = await ctx.service.readCursor(ctx.line);

  expect(reply).toStrictEqual({ kind: 'key-refused', reason: 'it does not take this key' });
});

test("it passes on what nixie's own network refuses", async () => {
  const ctx = setupTest();

  const refused = new PlaceRefusedError('https://coding.example', 'no rule allows it', {});

  const line: ServiceLine = {
    ...ctx.line,
    network: { fetch: () => Promise.reject(refused) },
  };

  await expect(ctx.service.stop(line, 'cloud.3f9a1c2e.a')).rejects.toBe(refused);
});

test('it gives the unknown outcome to a gateway that breaks the connection', async () => {
  const ctx = setupTest();

  const line: ServiceLine = {
    ...ctx.line,
    network: { fetch: () => Promise.reject(new TypeError('the connection broke')) },
  };

  const reply = await ctx.service.stop(line, 'cloud.3f9a1c2e.a');

  expect(reply).toStrictEqual({ kind: 'unknown', reason: 'connection_lost' });
});
