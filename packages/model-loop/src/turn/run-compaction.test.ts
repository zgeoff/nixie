import { expect, test } from 'bun:test';
import type { LoopRecord } from '../state/types.ts';
import { isUnlinked } from './run-compaction.ts';

type RecordSpec = LoopRecord extends infer Item
  ? Item extends LoopRecord
    ? Omit<Item, 'seq' | 'eventID' | 'atMs'>
    : never
  : never;

function setupTest() {
  return {
    build: (...specs: readonly RecordSpec[]): LoopRecord[] =>
      specs.map((spec, index) =>
        Object.assign(spec, { seq: index + 1, eventID: `e-${index + 1}`, atMs: 1 }),
      ),
  };
}

test.each(['held', 'unknown'] as const)(
  '#isUnlinked flags a transcript with a %s call',
  (outcome) => {
    const ctx = setupTest();

    const records = ctx.build({
      kind: 'call-ended',
      endsTurn: false,
      turnID: 't-1',
      callID: 'c-1',
      outcome,
      sources: [],
      isPrivate: false,
      isUntraced: false,
      holdID: null,
      erased: false,
    });

    expect(isUnlinked(records)).toBe(true);
  },
);

test('#isUnlinked carries the flag of a readable summary forward', () => {
  const ctx = setupTest();

  const records = ctx.build({
    kind: 'compacted',
    turnID: null,
    requestID: null,
    covers: [],
    unlinked: true,
    erased: false,
  });

  expect(isUnlinked(records)).toBe(true);
});

test('#isUnlinked leaves out a held call from before a renewal', () => {
  const ctx = setupTest();

  const records = ctx.build(
    {
      kind: 'call-ended',
      endsTurn: false,
      turnID: 't-1',
      callID: 'c-1',
      outcome: 'held',
      sources: [],
      isPrivate: false,
      isUntraced: false,
      holdID: null,
      erased: true,
    },
    {
      kind: 'renewed',
      reason: 'forget',
      afterMessageID: null,
      sources: [],
      untracedSummaries: 0,
      erased: false,
    },
    {
      kind: 'call-ended',
      endsTurn: false,
      turnID: 't-2',
      callID: 'c-2',
      outcome: 'done',
      sources: [],
      isPrivate: false,
      isUntraced: false,
      holdID: null,
      erased: false,
    },
  );

  expect(isUnlinked(records)).toBe(false);
});

test('#isUnlinked flags a transcript with a finished call whose tool names no source', () => {
  const ctx = setupTest();

  const records = ctx.build({
    kind: 'call-ended',
    endsTurn: false,
    turnID: 't-1',
    callID: 'c-1',
    outcome: 'done',
    sources: [],
    isPrivate: false,
    isUntraced: true,
    holdID: null,
    erased: false,
  });

  expect(isUnlinked(records)).toBe(true);
});
