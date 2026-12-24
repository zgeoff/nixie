import { expect, test } from 'bun:test';
import type { LoopRecord } from '../state/types.ts';
import { pickRequestRecords } from './pick-request-records.ts';

type RecordSpec = LoopRecord extends infer Item
  ? Item extends LoopRecord
    ? Omit<Item, 'seq' | 'eventID' | 'atMs' | 'erased'> & { readonly erased?: boolean }
    : never
  : never;

function setupTest() {
  return {
    // Each record's event ID is its key, so a test names the records it expects.
    pick: (specs: Readonly<Record<string, RecordSpec>>) => {
      const records = Object.entries(specs).map(([eventID, spec], index): LoopRecord =>
        Object.assign(spec, { seq: index + 1, eventID, atMs: 1, erased: spec.erased ?? false }),
      );

      const picked = pickRequestRecords(records);

      return {
        shown: picked.shown.map((record) => record.eventID),
        recent: picked.recent.map((record) => record.eventID),
      };
    },
    input: (turnID: string, erased = false): RecordSpec => ({
      kind: 'input',
      zone: 'UTC',
      turnID,
      wake: false,
      messageID: `m-${turnID}`,
      source: { type: 'chat.message', id: `m-${turnID}` },
      sentAtMs: 1,
      erased,
    }),
    answer: (turnID: string, toolUseIDs: readonly string[] = []): RecordSpec => ({
      kind: 'message',
      turnID,
      requestID: `r-${turnID}`,
      stop: toolUseIDs.length === 0 ? 'end' : 'tool_uses',
      toolUses: toolUseIDs.map((id) => ({ id, name: 'shelf_list' })),
      contextTokens: null,
      reply: null,
    }),
    context: (turnID: string): RecordSpec => ({
      kind: 'context',
      zone: 'UTC',
      turnID,
      sources: [],
      shownItems: [],
    }),
    result: (turnID: string, toolUseID: string): RecordSpec => ({
      kind: 'tool-use-ended',
      turnID,
      toolUseID,
      outcome: 'done',
      sources: [],
      shownItems: [],
      loads: [],
      isPrivate: false,
      isUntraced: false,
      endsTurn: false,
      hasChanged: false,
    }),
    turnEnd: (turnID: string, omitted = false): RecordSpec => ({
      kind: 'turn-ended',
      turnID,
      outcome: 'finished',
      silent: omitted,
      omitted,
    }),
  };
}

test('it picks every record of a transcript that never reopened', () => {
  const ctx = setupTest();

  const picked = ctx.pick({
    'input-1': ctx.input('t-1'),
    'answer-1': ctx.answer('t-1', ['c-1']),
    'call-1': { kind: 'tool-use-input', turnID: 't-1', toolUseID: 'c-1' },
    'result-1': ctx.result('t-1', 'c-1'),
  });

  expect(picked).toStrictEqual({
    shown: ['input-1', 'answer-1', 'call-1', 'result-1'],
    recent: [],
  });
});

test('it leaves out the records of an omitted turn, and keeps a summary made in it', () => {
  const ctx = setupTest();

  const picked = ctx.pick({
    'input-1': ctx.input('t-1'),
    'wake-2': { kind: 'input', turnID: 't-2', wake: true, key: 'clock' },
    'summary-2': { kind: 'compacted', zone: 'UTC', turnID: 't-2', requestID: 'r-2' },
    'answer-2': ctx.answer('t-2', ['c-2']),
    'end-2': ctx.turnEnd('t-2', true),
    'input-3': ctx.input('t-3'),
  });

  expect(picked).toStrictEqual({ shown: ['summary-2', 'input-3'], recent: ['input-1'] });
});

test("it picks the newest summary, its turn's own messages and context, and what came after", () => {
  const ctx = setupTest();

  const picked = ctx.pick({
    'input-1': ctx.input('t-1'),
    'summary-1': { kind: 'compacted', zone: 'UTC', turnID: 't-1', requestID: 'r-1' },
    'answer-1': ctx.answer('t-1'),
    'input-2': ctx.input('t-2'),
    'context-2': ctx.context('t-2'),
    'heads-up-2': { kind: 'heads-up', zone: 'UTC', turnID: 't-2' },
    'answer-2': ctx.answer('t-2', ['c-2']),
    'call-2': { kind: 'tool-use-input', turnID: 't-2', toolUseID: 'c-2' },
    'result-2': ctx.result('t-2', 'c-2'),
    'summary-2': { kind: 'compacted', zone: 'UTC', turnID: 't-2', requestID: 'r-2' },
    'answer-3': ctx.answer('t-2'),
  });

  expect(picked).toStrictEqual({
    shown: ['input-2', 'context-2', 'heads-up-2', 'summary-2', 'answer-3'],
    recent: ['input-1', 'answer-1'],
  });
});

test('it leaves tool uses, results and forgotten messages out of the recent messages', () => {
  const ctx = setupTest();

  const picked = ctx.pick({
    'input-1': ctx.input('t-1', true),
    'answer-1': ctx.answer('t-1', ['c-1']),
    'call-1': { kind: 'tool-use-input', turnID: 't-1', toolUseID: 'c-1' },
    'result-1': ctx.result('t-1', 'c-1'),
    'answer-2': ctx.answer('t-1'),
    summary: { kind: 'compacted', zone: null, turnID: null, requestID: null },
  });

  expect(picked).toStrictEqual({ shown: ['summary'], recent: ['answer-2'] });
});

test("it picks a renewal, the newest summary before it, the open turn's messages and what came after", () => {
  const ctx = setupTest();

  const picked = ctx.pick({
    'summary-1': { kind: 'compacted', zone: null, turnID: null, requestID: null },
    'input-1': ctx.input('t-1'),
    'answer-1': ctx.answer('t-1'),
    'end-1': ctx.turnEnd('t-1'),
    'summary-2': { kind: 'compacted', zone: null, turnID: null, requestID: null },
    'input-2': ctx.input('t-2'),
    'forgotten-2': ctx.input('t-2', true),
    'context-2': ctx.context('t-2'),
    renewal: { kind: 'renewed', zone: 'UTC', reason: 'forget', afterMessageID: null, sources: [] },
    'answer-2': ctx.answer('t-2'),
  });

  expect(picked).toStrictEqual({
    shown: ['summary-2', 'input-2', 'renewal', 'answer-2'],
    recent: [],
  });
});

test('it picks an input recorded before the opening for a tool use answered after it', () => {
  const ctx = setupTest();

  const picked = ctx.pick({
    'call-1': { kind: 'tool-use-input', turnID: 't-1', toolUseID: 'c-1' },
    'call-2': { kind: 'tool-use-input', turnID: 't-1', toolUseID: 'c-2' },
    summary: { kind: 'compacted', zone: null, turnID: null, requestID: null },
    'answer-1': ctx.answer('t-1', ['c-1', 'c-2']),
    'call-2-again': { kind: 'tool-use-input', turnID: 't-1', toolUseID: 'c-2' },
  });

  expect(picked).toStrictEqual({
    shown: ['call-1', 'summary', 'answer-1', 'call-2-again'],
    recent: [],
  });
});
