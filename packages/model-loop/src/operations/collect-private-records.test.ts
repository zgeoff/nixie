import { expect, test } from 'bun:test';
import type { LoopRecord } from '../state/types.ts';
import { collectPrivateRecords } from './collect-private-records.ts';

type RecordSpec = LoopRecord extends infer Item
  ? Item extends LoopRecord
    ? Omit<Item, 'eventID' | 'atMs' | 'erased'>
    : never
  : never;

function setupTest() {
  return {
    build: (...specs: readonly RecordSpec[]): LoopRecord[] =>
      specs.map((spec) =>
        Object.assign(spec, { eventID: `e-${spec.seq}`, atMs: spec.seq, erased: false }),
      ),
    message: (seq: number, turnID: string): RecordSpec => ({
      seq,
      kind: 'message',
      turnID,
      requestID: `r-${seq}`,
      stop: 'end',
      calls: [],
      contextTokens: null,
      reply: null,
    }),
    ended: (seq: number, callID: string, isPrivate: boolean): RecordSpec => ({
      seq,
      kind: 'call-ended',
      endsTurn: false,
      turnID: 't-1',
      callID,
      outcome: 'done',
      sources: [],
      isPrivate,
      isUntraced: false,
      holdID: null,
    }),
  };
}

test('it hides a private call, every message and call later in its turn, and every later summary', () => {
  const ctx = setupTest();

  const records = ctx.build(
    ctx.message(1, 't-1'),
    { seq: 2, kind: 'call-input', turnID: 't-1', callID: 'c-1' },
    ctx.ended(3, 'c-1', true),
    ctx.message(4, 't-1'),
    { seq: 5, kind: 'call-input', turnID: 't-1', callID: 'c-2' },
    ctx.ended(6, 'c-2', false),
    ctx.message(7, 't-2'),
    { seq: 8, kind: 'compacted', turnID: 't-2', requestID: 'r-8', covers: [], unlinked: false },
  );

  expect([...collectPrivateRecords(records)]).toStrictEqual([
    'e-2',
    'e-3',
    'e-4',
    'e-5',
    'e-6',
    'e-8',
  ]);
});

test('it hides nothing when no call is private', () => {
  const ctx = setupTest();

  const records = ctx.build(
    ctx.message(1, 't-1'),
    { seq: 2, kind: 'call-input', turnID: 't-1', callID: 'c-1' },
    ctx.ended(3, 'c-1', false),
    { seq: 4, kind: 'compacted', turnID: 't-1', requestID: 'r-4', covers: [], unlinked: false },
  );

  expect([...collectPrivateRecords(records)]).toStrictEqual([]);
});
