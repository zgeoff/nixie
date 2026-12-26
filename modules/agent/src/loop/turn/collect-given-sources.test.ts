import { expect, test } from 'bun:test';
import type { LoopRecord } from '../state/types.ts';
import { collectGivenSources } from './collect-given-sources.ts';

type RecordSpec = LoopRecord extends infer Item
  ? Item extends LoopRecord
    ? Omit<Item, 'seq' | 'eventID' | 'atMs' | 'erased'>
    : never
  : never;

function setupTest() {
  return {
    build: (...specs: readonly RecordSpec[]): LoopRecord[] =>
      specs.map((spec, index) =>
        Object.assign(spec, {
          seq: index + 1,
          eventID: `e-${String(index + 1)}`,
          atMs: index + 1,
          erased: false,
        }),
      ),
    input: (turnID: string): RecordSpec => ({
      kind: 'input',
      zone: 'UTC',
      turnID,
      wake: false,
      messageID: `m-${turnID}`,
      source: { type: 'chat.message', id: `m-${turnID}` },
      sentAtMs: 1,
    }),
    context: (turnID: string, itemID: string, version: number): RecordSpec => ({
      kind: 'context',
      zone: 'UTC',
      turnID,
      sources: [{ type: 'memory.item', id: itemID }],
      shownItems: [`memory:${itemID}@${String(version)}`],
    }),
    ended: (turnID: string): RecordSpec => ({
      kind: 'turn-ended',
      turnID,
      outcome: 'finished',
      silent: false,
      omitted: false,
    }),
  };
}

test('it gives every shown item and source the transcript still carries, so a source sends an item once', () => {
  const ctx = setupTest();

  const records = ctx.build(
    ctx.input('t-1'),
    ctx.context('t-1', 'pin', 1),
    ctx.ended('t-1'),
    ctx.input('t-2'),
    ctx.context('t-2', 'trigger', 3),
  );

  expect(collectGivenSources(records)).toStrictEqual({
    given: [
      { type: 'memory.item', id: 'pin' },
      { type: 'memory.item', id: 'trigger' },
    ],
    givenItems: ['memory:pin@1', 'memory:trigger@3'],
  });
});

test('it gives each version of an edited item that the transcript carries, so a source sends the new version once', () => {
  const ctx = setupTest();

  const records = ctx.build(
    ctx.input('t-1'),
    ctx.context('t-1', 'pin', 1),
    ctx.ended('t-1'),
    ctx.input('t-2'),
    ctx.context('t-2', 'pin', 2),
  );

  expect(collectGivenSources(records).givenItems).toStrictEqual(['memory:pin@1', 'memory:pin@2']);
});

test("it keeps the compacting turn's context and drops what came before the summary", () => {
  const ctx = setupTest();

  const records = ctx.build(
    ctx.input('t-1'),
    ctx.context('t-1', 'old', 1),
    ctx.ended('t-1'),
    ctx.input('t-2'),
    ctx.context('t-2', 'pin', 1),
    { kind: 'compacted', zone: 'UTC', turnID: 't-2', requestID: 'r-1' },
    ctx.context('t-2', 'after', 1),
  );

  expect(collectGivenSources(records).givenItems).toStrictEqual(['memory:pin@1', 'memory:after@1']);
});

test('it keeps only the context that came after a renewal', () => {
  const ctx = setupTest();

  const records = ctx.build(
    ctx.input('t-1'),
    ctx.context('t-1', 'old', 1),
    ctx.ended('t-1'),
    ctx.input('t-2'),
    ctx.context('t-2', 'pin', 1),
    { kind: 'renewed', zone: 'UTC', reason: 'forget', afterMessageID: null, sources: [] },
    ctx.context('t-2', 'after', 1),
  );

  expect(collectGivenSources(records).givenItems).toStrictEqual(['memory:after@1']);
});

test('it drops the shown items and sources of a context record a forget erased', () => {
  const ctx = setupTest();

  const records = ctx.build(
    ctx.input('t-1'),
    ctx.context('t-1', 'forgotten', 1),
    ctx.context('t-1', 'kept', 1),
  );

  Object.assign(records[1] ?? {}, { erased: true });

  expect(collectGivenSources(records)).toStrictEqual({
    given: [{ type: 'memory.item', id: 'kept' }],
    givenItems: ['memory:kept@1'],
  });
});
