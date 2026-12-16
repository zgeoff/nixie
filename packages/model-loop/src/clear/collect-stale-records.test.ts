import { expect, test } from 'bun:test';
import type { Ref } from '@heynixie/core';
import type { LoopRecord } from '../state/types.ts';
import { collectStaleRecords } from './collect-stale-records.ts';

type RecordSpec = LoopRecord extends infer Item
  ? Item extends LoopRecord
    ? Omit<Item, 'eventID' | 'atMs' | 'erased'> & { readonly erased?: boolean }
    : never
  : never;

function setupTest() {
  const message = { type: 'conversation.message', id: 'm-1' };
  const note = { type: 'notes.item', id: 'n-1' };

  return {
    message,
    note,

    // Records with an event ID named after their seq, so a test reads which went stale.
    build: (...specs: readonly RecordSpec[]): LoopRecord[] =>
      specs.map((spec) =>
        Object.assign(spec, {
          eventID: `e-${spec.seq}`,
          atMs: spec.seq,
          erased: spec.erased ?? false,
        }),
      ),
    forget: (seq: number, subject: Ref = note) => ({ seq, subject }),
  };
}

test('it finds nothing stale before any forget', () => {
  const ctx = setupTest();

  const records = ctx.build({
    seq: 1,
    kind: 'input',
    wake: false,
    turnID: 't-1',
    messageID: 'm-1',
    source: ctx.message,
  });

  expect(collectStaleRecords(records, [])).toBeNull();
});

test('it clears every transcript record from before the forget and keeps structure and a linked summary', () => {
  const ctx = setupTest();

  const records = ctx.build(
    { seq: 1, kind: 'input', wake: false, turnID: 't-1', messageID: 'm-1', source: ctx.message },
    { seq: 2, kind: 'context', turnID: 't-1', sources: [] },
    { seq: 3, kind: 'request-started', turnID: 't-1', requestID: 'r-1', purpose: 'turn' },
    {
      seq: 4,
      kind: 'message',
      turnID: 't-1',
      requestID: 'r-1',
      stop: 'calls',
      calls: [{ id: 'c-1', name: 'notes_write' }],
      contextTokens: null,
      reply: null,
    },
    { seq: 5, kind: 'call-input', turnID: 't-1', callID: 'c-1' },
    {
      seq: 6,
      kind: 'call-ended',
      endsTurn: false,
      turnID: 't-1',
      callID: 'c-1',
      outcome: 'done',
      sources: [],
      isPrivate: false,
      isUntraced: false,
      holdID: null,
    },
    {
      seq: 7,
      kind: 'compacted',
      turnID: 't-1',
      requestID: 'r-2',
      covers: [ctx.message],
      unlinked: false,
    },
    {
      seq: 8,
      kind: 'turn-ended',
      silent: false,
      omitted: false,
      turnID: 't-1',
      outcome: 'finished',
    },
    { seq: 9, kind: 'cursor', messageID: 'm-2' },
  );

  expect(collectStaleRecords(records, [ctx.forget(10)])).toStrictEqual({
    forgetSeq: 10,
    eventIDs: ['e-1', 'e-2', 'e-4', 'e-5', 'e-6'],
    untracedSummaries: 0,
  });
});

test('it clears an answer a request that started before the forget wrote after it', () => {
  const ctx = setupTest();

  const records = ctx.build(
    { seq: 1, kind: 'request-started', turnID: 't-1', requestID: 'r-1', purpose: 'turn' },
    {
      seq: 3,
      kind: 'message',
      turnID: 't-1',
      requestID: 'r-1',
      stop: 'calls',
      calls: [{ id: 'c-1', name: 'notes_write' }],
      contextTokens: null,
      reply: null,
    },
    { seq: 4, kind: 'call-input', turnID: 't-1', callID: 'c-1' },
    {
      seq: 5,
      kind: 'call-ended',
      endsTurn: false,
      turnID: 't-1',
      callID: 'c-1',
      outcome: 'done',
      sources: [],
      isPrivate: false,
      isUntraced: false,
      holdID: null,
    },
  );

  expect(collectStaleRecords(records, [ctx.forget(2)])).toStrictEqual({
    forgetSeq: 2,
    eventIDs: ['e-3', 'e-4', 'e-5'],
    untracedSummaries: 0,
  });
});

test('it keeps what a request that started after the forget wrote', () => {
  const ctx = setupTest();

  const records = ctx.build(
    {
      seq: 2,
      kind: 'renewed',
      reason: 'forget',
      afterMessageID: null,
      sources: [],
      untracedSummaries: 0,
    },
    { seq: 3, kind: 'request-started', turnID: 't-1', requestID: 'r-1', purpose: 'turn' },
    {
      seq: 4,
      kind: 'message',
      turnID: 't-1',
      requestID: 'r-1',
      stop: 'end',
      calls: [],
      contextTokens: null,
      reply: null,
    },
  );

  expect(collectStaleRecords(records, [ctx.forget(1)])).toBeNull();
});

test('it clears a summary of a write whose result the loop never saw', () => {
  const ctx = setupTest();

  const records = ctx.build({
    seq: 1,
    kind: 'compacted',
    turnID: 't-1',
    requestID: 'r-1',
    covers: [],
    unlinked: true,
  });

  expect(collectStaleRecords(records, [ctx.forget(2)])).toStrictEqual({
    forgetSeq: 2,
    eventIDs: ['e-1'],
    untracedSummaries: 1,
  });
});

test('it clears a copy written after the forget of the subject it copies', () => {
  const ctx = setupTest();

  const records = ctx.build({
    seq: 2,
    kind: 'input',
    wake: false,
    turnID: 't-1',
    messageID: 'm-1',
    source: ctx.message,
  });

  expect(collectStaleRecords(records, [ctx.forget(1, ctx.message)])).toStrictEqual({
    forgetSeq: 1,
    eventIDs: ['e-2'],
    untracedSummaries: 0,
  });
});

test('it leaves out a record already erased', () => {
  const ctx = setupTest();

  const records = ctx.build({
    seq: 1,
    kind: 'input',
    wake: false,
    turnID: 't-1',
    messageID: 'm-1',
    source: ctx.message,
    erased: true,
  });

  expect(collectStaleRecords(records, [ctx.forget(2)])).toBeNull();
});

test('it clears a wake from before the forget and keeps one written after it', () => {
  const ctx = setupTest();

  const records = ctx.build(
    { seq: 1, kind: 'input', wake: true, turnID: 't-1', key: 'clock-1' },
    { seq: 3, kind: 'input', wake: true, turnID: 't-2', key: 'clock-2' },
  );

  expect(collectStaleRecords(records, [ctx.forget(2)])).toStrictEqual({
    forgetSeq: 2,
    eventIDs: ['e-1'],
    untracedSummaries: 0,
  });
});
