import { expect, test } from 'bun:test';
import { collectHistoryEntries } from './collect-history-entries.ts';
import { buildMockMemoryVersion } from './test-utils/build-mock-memory-version.ts';

test('it lists versions and changes of state newest first, each change after its own version', () => {
  const removed = { version: 1, isRemoved: true } as const;
  const second = buildMockMemoryVersion({ version: 2, atMs: 20 });
  const third = buildMockMemoryVersion({ version: 3, atMs: 40 });
  const lapsed = { kind: 'lapsed', version: 2, atMs: 30, actorID: 'system/memory' } as const;

  // A restore that dropped the end time shares its time with the version it wrote.
  const restored = { kind: 'restored', version: 3, atMs: 40, actorID: 'you' } as const;

  expect(
    collectHistoryEntries({
      history: [removed, second, third],
      stateChanges: [lapsed, restored],
    }),
  ).toStrictEqual([
    { kind: 'state-change', change: restored },
    { kind: 'version', version: third, before: second },
    { kind: 'state-change', change: lapsed },
    { kind: 'version', version: second, before: null },
    { kind: 'removed', version: 1 },
  ]);
});

test('it keeps a change of a version that the history leaves out, as the oldest', () => {
  const second = buildMockMemoryVersion({ version: 2 });
  const retired = { kind: 'retired', version: 1, atMs: 5, actorID: 'you' } as const;

  expect(collectHistoryEntries({ history: [second], stateChanges: [retired] })).toStrictEqual([
    { kind: 'version', version: second, before: null },
    { kind: 'state-change', change: retired },
  ]);
});
