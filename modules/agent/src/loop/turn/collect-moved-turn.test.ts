import { expect, test } from 'bun:test';
import type { LoopRecord } from '../state/types.ts';
import { collectMovedTurn } from './collect-moved-turn.ts';

type RecordSpec = LoopRecord extends infer Item
  ? Item extends LoopRecord
    ? Omit<Item, 'seq' | 'eventID' | 'atMs' | 'erased'> & { readonly erased?: boolean }
    : never
  : never;

function setupTest() {
  return {
    // Each record's event ID is its key, so a test names the records it expects.
    collect: (specs: Readonly<Record<string, RecordSpec>>) => {
      const records = Object.entries(specs).map(([eventID, spec], index): LoopRecord =>
        Object.assign(spec, { seq: index + 1, eventID, atMs: 1, erased: spec.erased ?? false }),
      );

      return collectMovedTurn({ turnID: 't-1', records }).map((record) => record.eventID);
    },
    input: (messageID: string, erased = false): RecordSpec => ({
      kind: 'input',
      zone: 'UTC',
      turnID: 't-1',
      wake: false,
      messageID,
      source: { type: 'chat.message', id: messageID },
      sentAtMs: 1,
      erased,
    }),
    answer: (toolUseID: string): RecordSpec => ({
      kind: 'message',
      turnID: 't-1',
      requestID: `r-${toolUseID}`,
      stop: 'tool_uses',
      toolUses: [{ id: toolUseID, name: 'shelf_list' }],
      contextTokens: null,
      reply: null,
    }),
    result: (toolUseID: string, erased = false): RecordSpec => ({
      kind: 'tool-use-ended',
      turnID: 't-1',
      toolUseID,
      outcome: 'done',
      sources: [],
      shownItems: [],
      loads: [],
      isPrivate: false,
      isUntraced: false,
      endsTurn: false,
      hasChanged: false,
      erased,
    }),
    renewal: (reason: 'model' | 'forget'): RecordSpec => ({
      kind: 'renewed',
      zone: 'UTC',
      reason,
      afterMessageID: null,
      sources: [],
    }),
  };
}

test('it keeps the messages, answers, calls and results of the turn, and leaves its context behind', () => {
  const ctx = setupTest();

  const kept = ctx.collect({
    input: ctx.input('m-1'),
    context: { kind: 'context', zone: 'UTC', turnID: 't-1', sources: [], shownItems: [] },
    answer: ctx.answer('c-1'),
    call: { kind: 'tool-use-input', turnID: 't-1', toolUseID: 'c-1' },
    result: ctx.result('c-1'),
  });

  expect(kept).toStrictEqual(['input', 'answer', 'call', 'result']);
});

test('it leaves out the calls that an earlier rebuild for a forget took out', () => {
  const ctx = setupTest();

  const kept = ctx.collect({
    'input-1': ctx.input('m-1'),
    'forgotten-1': ctx.input('m-2', true),
    'answer-1': ctx.answer('c-1'),
    'result-1': ctx.result('c-1', true),
    renewal: ctx.renewal('forget'),
    'answer-2': ctx.answer('c-2'),
    'result-2': ctx.result('c-2'),
  });

  expect(kept).toStrictEqual(['input-1', 'answer-2', 'result-2']);
});

test('it keeps the calls of each model when the turn moves twice', () => {
  const ctx = setupTest();

  const kept = ctx.collect({
    input: ctx.input('m-1'),
    'answer-1': ctx.answer('c-1'),
    'result-1': ctx.result('c-1'),
    renewal: ctx.renewal('model'),
    'answer-2': ctx.answer('c-2'),
    'result-2': ctx.result('c-2'),
  });

  expect(kept).toStrictEqual(['input', 'answer-1', 'result-1', 'answer-2', 'result-2']);
});

test('it collects nothing when no turn is open', () => {
  expect(collectMovedTurn(null)).toStrictEqual([]);
});
