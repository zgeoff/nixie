import { expect, test } from 'bun:test';
import type { LoopRecord } from '../state/types.ts';
import { collectGivenSources } from './collect-given-sources.ts';

test('it collects the sources of context from the compacting turn and after, unless erased', () => {
  const contexts = (
    [
      [1, 'turn-a', 'dropped', false],
      [2, 'turn-b', 'compacting-turn', false],
      [4, 'turn-c', 'after', false],
      [5, 'turn-d', 'forgotten', true],
    ] as const
  ).map(([seq, turnID, id, erased]): LoopRecord => ({
    seq,
    eventID: `event-${String(seq)}`,
    atMs: seq,
    erased,
    kind: 'context',
    turnID,
    sources: [{ type: 'skill-catalog', id }],
  }));

  const compacted: LoopRecord = {
    seq: 3,
    eventID: 'event-3',
    atMs: 3,
    erased: false,
    kind: 'compacted',
    turnID: 'turn-b',
    requestID: null,
    covers: [],
    unlinked: false,
  };

  expect(
    collectGivenSources([...contexts.slice(0, 2), compacted, ...contexts.slice(2)]),
  ).toStrictEqual([
    { type: 'skill-catalog', id: 'compacting-turn' },
    { type: 'skill-catalog', id: 'after' },
  ]);
});

test('it collects the sources of every context when nothing compacted', () => {
  const context: LoopRecord = {
    seq: 1,
    eventID: 'event-1',
    atMs: 1,
    erased: false,
    kind: 'context',
    turnID: 'turn-a',
    sources: [{ type: 'skill-catalog', id: 'first' }],
  };

  expect(collectGivenSources([context])).toStrictEqual([{ type: 'skill-catalog', id: 'first' }]);
});
