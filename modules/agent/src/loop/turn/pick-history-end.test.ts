import { expect, test } from 'bun:test';
import type { LoopRecord } from '../state/types.ts';
import { pickHistoryEnd } from './pick-history-end.ts';

type RecordSpec = LoopRecord extends infer Item
  ? Item extends LoopRecord
    ? Omit<Item, 'seq' | 'eventID' | 'atMs'>
    : never
  : never;

function setupTest() {
  return {
    source: { type: 'message', id: 'm-1' },
    build: (...specs: readonly RecordSpec[]): LoopRecord[] =>
      specs.map((spec, index) =>
        Object.assign(spec, { seq: index + 1, eventID: `e-${index + 1}`, atMs: 1 }),
      ),
  };
}

test("it ends just before the open turn's message that a clear kept", () => {
  const ctx = setupTest();

  const records = ctx.build(
    {
      kind: 'input',
      zone: 'UTC',
      wake: false,
      turnID: 't-0',
      messageID: 'm-2',
      source: ctx.source,
      sentAtMs: 1,
      erased: false,
    },
    {
      kind: 'turn-ended',
      silent: false,
      omitted: false,
      turnID: 't-0',
      outcome: 'finished',
      erased: false,
    },
    {
      kind: 'input',
      zone: 'UTC',
      wake: false,
      turnID: 't-1',
      messageID: 'm-3',
      source: ctx.source,
      sentAtMs: 1,
      erased: false,
    },
  );

  expect(pickHistoryEnd(records)).toStrictEqual({ messageID: 'm-3', isIncluded: false });
});

test('it ends at the newest message read when the clear took the open turn too', () => {
  const ctx = setupTest();

  const records = ctx.build(
    {
      kind: 'input',
      zone: 'UTC',
      wake: false,
      turnID: 't-1',
      messageID: 'm-3',
      source: ctx.source,
      sentAtMs: 1,
      erased: true,
    },
    { kind: 'cleared', reason: 'forget', erased: false },
  );

  expect(pickHistoryEnd(records)).toStrictEqual({ messageID: 'm-3', isIncluded: true });
});

test('it has no end before the thread read anything', () => {
  expect(pickHistoryEnd([])).toBeNull();
});

test('it ends at the newest message read when the open turn only woke', () => {
  const ctx = setupTest();

  const records = ctx.build(
    {
      kind: 'input',
      zone: 'UTC',
      wake: false,
      turnID: 't-0',
      messageID: 'm-2',
      source: ctx.source,
      sentAtMs: 1,
      erased: false,
    },
    {
      kind: 'turn-ended',
      silent: false,
      omitted: false,
      turnID: 't-0',
      outcome: 'finished',
      erased: false,
    },
    { kind: 'input', wake: true, turnID: 't-1', key: 'clock-1', erased: false },
  );

  expect(pickHistoryEnd(records)).toStrictEqual({ messageID: 'm-2', isIncluded: true });
});
