import { expect, onTestFinished, test } from 'bun:test';
import { createATCCoding } from '@heynixie/coding-atc';
import { sealedSecretMark } from '@heynixie/kernel';
import { waitFor } from '@zgeoff/testing';
import { startCodingAPI } from './start-coding-api.ts';

function setupTest() {
  const clock = { atMs: 1_800_000_000_000 };
  const api = startCodingAPI(() => clock.atMs);

  onTestFinished(api.stop);

  const work = new AbortController();

  const line = {
    url: api.url,
    key: { [sealedSecretMark]: true } as const,
    signal: work.signal,
    network: {
      fetch: (url: string, init?: RequestInit) => {
        const headers = new Headers(init?.headers);

        headers.set('authorization', 'Bearer pear-pear-pear');

        return fetch(url, { ...init, headers });
      },
    },
  };

  return { api, work, line, service: createATCCoding({ clock: { now: () => clock.atMs } }) };
}

test('it lists each session with what nixie sent it', async () => {
  const ctx = setupTest();

  ctx.api.updateSession({ name: 'Paint the shed', add: true });

  const sessionID = 'studio.3f9a1c2e.added-1';

  await ctx.service.steer(ctx.line, sessionID, 'Use green.');
  await ctx.service.message(ctx.line, sessionID, 'Which brush?', 'message-1');
  await ctx.service.message(ctx.line, sessionID, 'Which brush?', 'message-1');

  expect(ctx.api.list()).toStrictEqual([
    {
      name: 'Paint the shed',
      state: 'running',
      machine: 'studio/default',
      prompt: 'Paint the shed green.',
      received: [
        { kind: 'steer', text: 'Use green.' },
        { kind: 'message', text: 'Which brush?' },
      ],
    },
  ]);
});

test('it writes what a session does into the trail that nixie reads', async () => {
  const ctx = setupTest();
  const sessionID = 'studio.3f9a1c2e.added-1';

  ctx.api.updateSession({ name: 'Paint the shed', add: true });

  await ctx.service.message(ctx.line, sessionID, 'Which brush?', 'message-1');

  ctx.api.updateSession({
    name: 'Paint the shed',
    note: { label: 'blocked', text: 'The tin is empty.' },
    answer: 'The wide one.',
    state: 'waiting',
    question: 'Shall I buy paint?',
  });

  const trail = await ctx.service.readEvents(ctx.line, { cursor: 'g0', waitMs: 0 });
  const read = await ctx.service.read(ctx.line, sessionID, { prompt: false, turns: 0 });

  const facts = { sessionID, atMs: 1_800_000_000_000 };

  expect({ trail, read }).toStrictEqual({
    trail: {
      kind: 'ok',
      value: {
        cursor: 'g3',
        events: [
          {
            ...facts,
            key: 'cloud.3f9a1c2e|d1',
            kind: 'note',
            label: 'blocked',
            text: 'The tin is empty.',
          },
          {
            ...facts,
            key: 'cloud.3f9a1c2e|d2',
            kind: 'answered',
            messageRef: 'm1',
            text: 'The wide one.',
          },
          { ...facts, key: 'cloud.3f9a1c2e|d3', kind: 'touched' },
        ],
      },
    },
    read: {
      kind: 'ok',
      value: {
        target: 'studio/default',
        name: 'Paint the shed',
        state: 'waiting',
        question: 'Shall I buy paint?',
        lastReply: null,
        prompt: null,
        turns: [],
      },
    },
  });
});

test('it names the session that the service does not have', () => {
  const ctx = setupTest();

  expect(() => {
    ctx.api.updateSession({ name: 'Fix the gate', state: 'ended' });
  }).toThrow('the coding service has no session named Fix the gate');
});

test('it opens a permission menu for a session that nixie did not start', async () => {
  const ctx = setupTest();

  ctx.api.updateSession({ name: 'Edit the garden', add: true, permissionMenu: true });

  const menu = await ctx.service.readMenu(ctx.line, 'studio.3f9a1c2e.added-1');

  expect(menu).toStrictEqual({
    kind: 'ok',
    value: {
      text: 'May I edit the garden layout?',
      token: 'garden-layout-menu',
      options: [
        { number: 1, label: 'Allow once', isTicked: null, isPicked: true },
        { number: 2, label: 'Decline', isTicked: null, isPicked: false },
      ],
    },
  });
});

test('it records the menu option the assistant chose', async () => {
  const ctx = setupTest();

  ctx.api.updateSession({ name: 'Edit the garden', add: true, permissionMenu: true });

  const chosen = await ctx.service.choose(ctx.line, 'studio.3f9a1c2e.added-1', {
    token: 'garden-layout-menu',
    option: 1,
    label: 'Allow once',
  });

  expect({ chosen, received: ctx.api.list()[0]?.received }).toStrictEqual({
    chosen: { kind: 'ok', value: { pressed: '1', menu: null } },
    received: [{ kind: 'choose', text: 'Allow once' }],
  });
});

test('it starts empty again, and takes the key again, after a reset', async () => {
  const ctx = setupTest();

  ctx.api.updateSession({ name: 'Paint the shed', add: true });
  ctx.api.update({ key: 'refused' });

  const refused = await ctx.service.readCursor(ctx.line);

  ctx.api.reset();

  const taken = await ctx.service.readCursor(ctx.line);

  expect({ kinds: [refused.kind, taken.kind], sessions: ctx.api.list() }).toStrictEqual({
    kinds: ['key-refused', 'ok'],
    sessions: [],
  });
});

test('it makes the session of a start that it holds, and no other for the same start later', async () => {
  const ctx = setupTest();

  const brief = {
    name: 'Fix the gate',
    prompt: 'Make the gate close.',
    repo: { url: 'https://code.example/garden/gate.git', ref: 'main' },
    target: 'studio/default',
    agent: null,
    model: null,
  };

  ctx.api.update({ holdStart: true });

  const held = ctx.service.start(ctx.line, brief, 'start-1');

  await waitFor(() => {
    expect(ctx.api.list()).toHaveLength(1);
  });

  ctx.work.abort();

  const lost = await held;

  const line = { ...ctx.line, signal: new AbortController().signal };

  const again = await ctx.service.start(line, brief, 'start-1');

  expect({ lost, again, sessions: ctx.api.list().length }).toStrictEqual({
    lost: { kind: 'unknown', reason: 'connection_lost' },
    again: { kind: 'ok', value: { sessionID: expect.any(String), state: 'running' } },
    sessions: 1,
  });
});
