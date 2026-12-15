import { expect, test } from 'bun:test';
import type { Execute, ExecuteRequest, Run } from '@heynixie/core';
import { makeScriptedListen } from './make-scripted-listen.ts';

function setupTest(runs: Run[]) {
  const received: string[] = [];
  const queue = [...runs];

  const execute: Execute = Object.assign(
    (request: ExecuteRequest): Promise<Run> => {
      received.push(request.code);

      return Promise.resolve(
        queue.shift() ?? { kind: 'stopped', steps: [], reason: 'no more runs' },
      );
    },
    { index: [] },
  );

  return { execute, received };
}

test('it sends each program of a turn through execute in order and replies with the last result', async () => {
  const ctx = setupTest([
    { kind: 'done', steps: [], result: 'described' },
    { kind: 'done', steps: [], result: { id: 'r1' } },
  ]);

  const session = await makeScriptedListen([['return 1', 'return 2']])(
    ctx.execute,
    new AbortController().signal,
  );

  const record = await session.ask('Schedule it.');

  expect(record).toStrictEqual({
    model: 'scripted',
    tools: ['execute'],
    calls: [
      { code: 'return 1', run: { kind: 'done', steps: [], result: 'described' } },
      { code: 'return 2', run: { kind: 'done', steps: [], result: { id: 'r1' } } },
    ],
    reply: 'done: {"id":"r1"}',
  });
});

test('it stops a turn at the first held run and sends no later program', async () => {
  const pending = { runId: 'run1', id: 'step2', operation: 'reminders.set', input: {} };
  const ctx = setupTest([{ kind: 'held', steps: [], pending }]);

  const session = await makeScriptedListen([['return 1', 'return 2']])(
    ctx.execute,
    new AbortController().signal,
  );

  const record = await session.ask('Schedule it.');

  expect({ reply: record.reply, received: ctx.received }).toStrictEqual({
    reply: 'waiting for approval of reminders.set',
    received: ['return 1'],
  });
});

test('it throws on an ask past the end of the script', async () => {
  const ctx = setupTest([]);

  const session = await makeScriptedListen([])(ctx.execute, new AbortController().signal);

  expect(session.ask('Hello.')).rejects.toThrow('the script has no turn 1');
});

test('it rejects an ask after the session closes and sends no program', async () => {
  const ctx = setupTest([]);

  const session = await makeScriptedListen([[]])(ctx.execute, new AbortController().signal);

  await session.close();

  const asked = session.ask('Hello.');

  expect(asked).rejects.toThrow('the session is closed');
  expect(ctx.received).toStrictEqual([]);
});

test('it settles close only after the running ask ends', async () => {
  const ctx = setupTest([{ kind: 'done', steps: [], result: 1 }]);

  const session = await makeScriptedListen([['return 1']])(
    ctx.execute,
    new AbortController().signal,
  );

  const pending = session.ask('Hello.');

  await session.close();

  expect(Bun.peek.status(pending)).toBe('fulfilled');
});
