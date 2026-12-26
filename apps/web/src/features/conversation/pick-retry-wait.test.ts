import { expect, test } from 'bun:test';
import { pickRetryWait } from './pick-retry-wait.ts';

test('it holds the wait that the stream tells of', () => {
  const wait = pickRetryWait(null, {
    kind: 'preview',
    preview: {
      kind: 'retry-wait',
      threadID: 'conversation',
      reason: 'overloaded',
      nextAtMs: 30_000,
    },
  });

  expect(wait).toStrictEqual({ reason: 'overloaded', nextAtMs: 30_000 });
});

test('it holds what the turn waits for in place of the time of its next try', () => {
  const wait = pickRetryWait(
    { reason: 'overloaded', nextAtMs: 30_000 },
    {
      kind: 'preview',
      preview: {
        kind: 'model-wait',
        threadID: 'conversation',
        waitsFor: { kind: 'sandbox-host' },
      },
    },
  );

  expect(wait).toStrictEqual({ waitsFor: { kind: 'sandbox-host' } });
});

test.each([
  ['the turn tries again', { kind: 'retry-wait-ended', threadID: 'conversation' }],
  ['a turn starts', { kind: 'turn-started', threadID: 'conversation', turnID: 'turn-2' }],
  [
    'the turn ends',
    { kind: 'turn-ended', threadID: 'conversation', turnID: 'turn-1', outcome: 'interrupted' },
  ],
] as const)('it drops the wait when %s', (_name, preview) => {
  expect(
    pickRetryWait({ reason: 'overloaded', nextAtMs: 30_000 }, { kind: 'preview', preview }),
  ).toBeNull();
});

test('it drops the wait when the stream opens again, which tells of one that is still on', () => {
  expect(
    pickRetryWait(
      { reason: 'overloaded', nextAtMs: 30_000 },
      { kind: 'opened', headSeq: 4, feedID: 'feed-1' },
    ),
  ).toBeNull();
});

test("it keeps the wait when a task's turn ends", () => {
  const wait = pickRetryWait(
    { reason: 'overloaded', nextAtMs: 30_000 },
    {
      kind: 'preview',
      preview: {
        kind: 'turn-ended',
        threadID: 'tasks/task-1',
        turnID: 'turn-1',
        outcome: 'finished',
      },
    },
  );

  expect(wait).toStrictEqual({ reason: 'overloaded', nextAtMs: 30_000 });
});
