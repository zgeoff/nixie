import { expect, test } from 'bun:test';
import { tasks } from './tasks.ts';

test("it gives each listed task's thread a system prompt rendered from that task's name", async () => {
  const delegating = tasks({
    system: (task) => `You are ${task.name}.`,
    dispatchFor: () => () =>
      Promise.resolve({
        kind: 'done',
        value: [
          { taskID: 'task-1', name: 'Seed order', brief: 'b', tools: [], runEventID: 'run-1' },
          { taskID: 'task-2', name: 'Hedge quotes', brief: 'b', tools: [], runEventID: 'run-2' },
        ],
      }),
    deliver: () => ({ kind: 'accepted', receipt: 'main' }),
    eraseTranscript: () => {
      // no transcript to erase in this test
    },
    tools: [],
    timers: { at: () => null, cancel: () => null },
    ownerZone: 'Australia/Sydney',
    readLastOwnerMessageAtMs: () => null,
  });

  const threads = await delegating.pool.list(new AbortController().signal);

  expect(threads.map((thread) => thread.system)).toStrictEqual([
    'You are Seed order.',
    'You are Hedge quotes.',
  ]);
});

test.each([0, -1, Number.NaN])('it refuses an idle clock whose wait is %p', (wakeAfterMs) => {
  expect(() =>
    tasks({
      dispatchFor: () => () => Promise.resolve({ kind: 'stopped' }),
      deliver: () => ({ kind: 'accepted', receipt: 'message-1' }),
      eraseTranscript: () => {
        // nothing to erase
      },
      tools: [],
      timers: { at: () => ({ kind: 'set' }), cancel: () => ({ kind: 'cancelled' }) },
      ownerZone: 'Australia/Sydney',
      readLastOwnerMessageAtMs: () => null,
      idleClock: {
        threadID: 'conversation',
        wakeAfterMs,
        readIdleSinceMs: () => null,
        wake: () => {
          // never due
        },
      },
    }),
  ).toThrowWithMessage(RangeError, /idleClock\.wakeAfterMs/u);
});
