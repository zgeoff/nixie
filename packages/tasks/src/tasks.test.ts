import { expect, test } from 'bun:test';
import { tasks } from './tasks.ts';

test("it gives each listed task's thread the system prompt it was made with", async () => {
  const delegating = tasks({
    system: 'You work alone on one brief.',
    dispatchFor: () => () =>
      Promise.resolve({
        kind: 'done',
        value: [{ taskID: 'task-1', tools: [], runEventID: 'run-1' }],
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

  expect(threads.map((thread) => thread.system)).toStrictEqual(['You work alone on one brief.']);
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
