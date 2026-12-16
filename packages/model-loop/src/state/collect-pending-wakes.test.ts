import { expect, test } from 'bun:test';
import { collectPendingWakes } from './collect-pending-wakes.ts';
import type { LoopRecord } from './types.ts';

type RecordSpec = LoopRecord extends infer Item
  ? Item extends LoopRecord
    ? Omit<Item, 'seq' | 'eventID' | 'atMs' | 'erased'>
    : never
  : never;

function setupTest() {
  return {
    // A thread's records in seq order, from short specs.
    build: (...specs: readonly RecordSpec[]): LoopRecord[] =>
      specs.map((spec, index) =>
        Object.assign(spec, {
          seq: index + 1,
          eventID: `e-${index + 1}`,
          atMs: index + 1,
          erased: false,
        }),
      ),
  };
}

test('it collects every wake on a thread that has read nothing', () => {
  const ctx = setupTest();
  const records = ctx.build({ kind: 'wake', key: 'clock-1' }, { kind: 'wake', key: 'clock-2' });

  expect(collectPendingWakes(records).map((record) => record.key)).toStrictEqual([
    'clock-1',
    'clock-2',
  ]);
});

test('it collects only the wakes after the last turn opened or cursor moved', () => {
  const ctx = setupTest();
  const source = { type: 'conversation.message', id: 'm-1' };

  const opened = ctx.build(
    { kind: 'wake', key: 'clock-1' },
    { kind: 'input', turnID: 't-1', wake: false, messageID: 'm-1', source },
    { kind: 'wake', key: 'clock-2' },
  );

  const moved = ctx.build(
    { kind: 'wake', key: 'clock-1' },
    { kind: 'cursor', messageID: 'm-1' },
    { kind: 'wake', key: 'clock-2' },
  );

  expect([
    collectPendingWakes(opened).map((record) => record.key),
    collectPendingWakes(moved).map((record) => record.key),
  ]).toStrictEqual([['clock-2'], ['clock-2']]);
});

test("it drops a wake queued before a turn the owner's decision on a held call opened", () => {
  const ctx = setupTest();

  const records = ctx.build(
    { kind: 'wake', key: 'clock-1' },
    { kind: 'settled', turnID: 't-1', callID: 'c-1', holdID: 'h-1' },
    { kind: 'wake', key: 'clock-2' },
  );

  expect(collectPendingWakes(records).map((record) => record.key)).toStrictEqual(['clock-2']);
});
