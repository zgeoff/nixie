import { expect, test } from 'bun:test';
import type { LoopRecord } from '../state/types.ts';
import { pickHistoryAnchor } from './pick-history-anchor.ts';

type RecordSpec = LoopRecord extends infer Item
  ? Item extends LoopRecord
    ? Omit<Item, 'seq' | 'eventID' | 'atMs' | 'erased'>
    : never
  : never;

function setupTest() {
  return {
    source: { type: 'message', id: 'm-1' },
    sentAtMs: 1,
    build: (...specs: readonly RecordSpec[]): LoopRecord[] =>
      specs.map((spec, index) =>
        Object.assign(spec, { seq: index + 1, eventID: `e-${index + 1}`, atMs: 1, erased: false }),
      ),
  };
}

test('it reads from the start of a thread that never opened a new transcript', () => {
  const ctx = setupTest();

  const records = ctx.build({
    kind: 'input',
    zone: 'UTC',
    wake: false,
    turnID: 't-1',
    messageID: 'm-1',
    source: ctx.source,
    sentAtMs: 1,
  });

  expect(pickHistoryAnchor(records)).toBeNull();
});

test("it reads after the message before the newest summary's turn", () => {
  const ctx = setupTest();

  const records = ctx.build(
    {
      kind: 'input',
      zone: 'UTC',
      wake: false,
      turnID: 't-1',
      messageID: 'm-1',
      source: ctx.source,
      sentAtMs: 1,
    },
    {
      kind: 'input',
      zone: 'UTC',
      wake: false,
      turnID: 't-2',
      messageID: 'm-3',
      source: ctx.source,
      sentAtMs: 1,
    },
    { kind: 'compacted', zone: 'UTC', turnID: 't-2', requestID: 'r-1' },
  );

  expect(pickHistoryAnchor(records)).toBe('m-1');
});

test('it reads after the message the newest renewal read after', () => {
  const ctx = setupTest();

  const records = ctx.build(
    { kind: 'compacted', zone: null, turnID: null, requestID: null },
    { kind: 'renewed', zone: 'UTC', reason: 'import', afterMessageID: 'm-7', sources: [] },
  );

  expect(pickHistoryAnchor(records)).toBe('m-7');
});

test('it reads after the message before a summary made in a woken turn, past the wakes', () => {
  const ctx = setupTest();

  const records = ctx.build(
    {
      kind: 'input',
      zone: 'UTC',
      wake: false,
      turnID: 't-1',
      messageID: 'm-1',
      source: ctx.source,
      sentAtMs: 1,
    },
    { kind: 'input', wake: true, turnID: 't-2', key: 'clock-1' },
    { kind: 'input', wake: true, turnID: 't-3', key: 'clock-2' },
    { kind: 'compacted', zone: 'UTC', turnID: 't-3', requestID: 'r-1' },
  );

  expect(pickHistoryAnchor(records)).toBe('m-1');
});
