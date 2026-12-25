import { expect, onTestFinished, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import { startCodingAPI } from './start-coding-api.ts';

function setupTest() {
  const api = startCodingAPI(() => 1_800_000_000_000);

  onTestFinished(api.stop);

  return {
    api,
    call: async (name: string, body: object, signal?: AbortSignal) => {
      const response = await fetch(new URL(name, api.url), {
        method: 'POST',
        headers: { authorization: 'Bearer pear-pear-pear', 'x-principal': 'nixie' },
        body: JSON.stringify(body),
        ...(signal === undefined ? {} : { signal }),
      });

      const text = await response.text();

      return { status: response.status, text };
    },
  };
}

test('it lists each session with what nixie sent it', async () => {
  const ctx = setupTest();

  ctx.api.updateSession({ name: 'Paint the shed', add: true });

  await ctx.call('steer', { sessionID: 'session-1', text: 'Use green.' });

  expect(ctx.api.list()).toStrictEqual([
    {
      name: 'Paint the shed',
      state: 'running',
      machine: 'studio/default',
      prompt: 'Paint the shed green.',
      received: [{ kind: 'steer', text: 'Use green.' }],
    },
  ]);
});

test('it writes what a session does into the trail that nixie reads', async () => {
  const ctx = setupTest();

  ctx.api.updateSession({ name: 'Paint the shed', add: true });

  await ctx.call('message', { sessionID: 'session-1', text: 'Which brush?', key: 'message-key' });

  ctx.api.updateSession({
    name: 'Paint the shed',
    note: { label: 'blocked', text: 'The tin is empty.' },
    answer: 'The wide one.',
    state: 'waiting',
    question: 'Shall I buy paint?',
  });

  const trail = await ctx.call('readEvents', { cursor: '0', waitMs: 0 });

  const read = await ctx.call('read', {
    sessionID: 'session-1',
    options: { prompt: false, turns: 0 },
  });

  const answers: Record<string, unknown> = {
    trail: JSON.parse(trail.text),
    read: JSON.parse(read.text),
  };

  expect(answers).toMatchObject({
    trail: {
      value: {
        events: [
          { kind: 'note', label: 'blocked', text: 'The tin is empty.' },
          { kind: 'answered', text: 'The wide one.' },
          { kind: 'touched' },
        ],
      },
    },
    read: { value: { state: 'waiting', question: 'Shall I buy paint?' } },
  });
});

test('it names the session that the service does not have', () => {
  const ctx = setupTest();

  expect(() => {
    ctx.api.updateSession({ name: 'Fix the gate', state: 'ended' });
  }).toThrow('the coding service has no session named Fix the gate');
});

test('it starts empty again, and takes the key again, after a reset', async () => {
  const ctx = setupTest();

  ctx.api.updateSession({ name: 'Paint the shed', add: true });
  ctx.api.update({ key: 'refused' });

  const refused = await ctx.call('readCursor', {});

  ctx.api.reset();

  const taken = await ctx.call('readCursor', {});

  expect({ statuses: [refused.status, taken.status], sessions: ctx.api.list() }).toStrictEqual({
    statuses: [401, 200],
    sessions: [],
  });
});

test('it makes the session of a start that it holds, and no other for the same start later', async () => {
  const ctx = setupTest();

  const caller = new AbortController();

  const start = {
    key: 'start-1',
    brief: { name: 'Fix the gate', prompt: 'Make the gate close.', target: 'studio/default' },
  };

  ctx.api.update({ holdStart: true });

  const held = ctx.call('start', start, caller.signal);

  await waitFor(() => {
    expect(ctx.api.list()).toHaveLength(1);
  });

  caller.abort();

  await expect(held).rejects.toThrow();

  const again = await ctx.call('start', start);

  expect({ again, sessions: ctx.api.list().length }).toStrictEqual({
    again: {
      status: 200,
      text: '{"kind":"ok","value":{"sessionID":"session-1","state":"running"}}',
    },
    sessions: 1,
  });
});
