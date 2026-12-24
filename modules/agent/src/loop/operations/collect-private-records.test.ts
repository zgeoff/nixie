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
      toolUses: [],
      contextTokens: null,
      reply: null,
    }),
    ended: (seq: number, toolUseID: string, isPrivate: boolean): RecordSpec => ({
      seq,
      kind: 'tool-use-ended',
      endsTurn: false,
      hasChanged: false,
      turnID: 't-1',
      toolUseID,
      outcome: 'done',
      sources: [],
      shownItems: [],
      loads: [],
      isPrivate,
      isUntraced: false,
    }),
  };
}

test('it hides a private tool use, every message and tool use later in its turn, and every later summary', () => {
  const ctx = setupTest();

  const records = ctx.build(
    ctx.message(1, 't-1'),
    { seq: 2, kind: 'tool-use-input', turnID: 't-1', toolUseID: 'c-1' },
    ctx.ended(3, 'c-1', true),
    ctx.message(4, 't-1'),
    { seq: 5, kind: 'tool-use-input', turnID: 't-1', toolUseID: 'c-2' },
    ctx.ended(6, 'c-2', false),
    ctx.message(7, 't-2'),
    { seq: 8, kind: 'compacted', zone: 'UTC', turnID: 't-2', requestID: 'r-8' },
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

test("it hides why a request ended later in a private tool use's turn, and shows it in another turn", () => {
  const ctx = setupTest();

  const records = ctx.build(
    { seq: 1, kind: 'tool-use-input', turnID: 't-1', toolUseID: 'c-1' },
    ctx.ended(2, 'c-1', true),
    {
      seq: 3,
      kind: 'request-ended',
      turnID: 't-1',
      requestID: 'r-3',
      purpose: 'turn',
      outcome: 'failed',
      error: 'unknown',
    },
    {
      seq: 4,
      kind: 'request-ended',
      turnID: 't-2',
      requestID: 'r-4',
      purpose: 'turn',
      outcome: 'failed',
      error: 'unknown',
    },
  );

  expect([...collectPrivateRecords(records)]).toStrictEqual(['e-1', 'e-2', 'e-3']);
});

test('it hides nothing when no tool use is private', () => {
  const ctx = setupTest();

  const records = ctx.build(
    ctx.message(1, 't-1'),
    { seq: 2, kind: 'tool-use-input', turnID: 't-1', toolUseID: 'c-1' },
    ctx.ended(3, 'c-1', false),
    { seq: 4, kind: 'compacted', zone: 'UTC', turnID: 't-1', requestID: 'r-4' },
  );

  expect([...collectPrivateRecords(records)]).toStrictEqual([]);
});
