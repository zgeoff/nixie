import { expect, test } from 'bun:test';
import type { LoopRecord } from '../state/types.ts';
import { collectSeenSources } from './collect-seen-sources.ts';

test('it collects the sources of results that ran or a gate stopped, after the last compaction and not erased', () => {
  const ended = (
    [
      [1, 'done', 'before-compaction', false],
      [3, 'done', 'read', false],
      [4, 'gated', 'shown', false],
      [5, 'denied', 'denied', false],
      [6, 'failed', 'failed', false],
      [7, 'done', 'forgotten', true],
    ] as const
  ).map(([seq, outcome, id, erased]): LoopRecord => ({
    seq,
    eventID: `event-${String(seq)}`,
    atMs: seq,
    erased,
    kind: 'call-ended',
    turnID: 'turn',
    callID: `call-${String(seq)}`,
    outcome,
    sources: [{ type: 'skill', id }],
    holdID: null,
    isPrivate: false,
    isUntraced: false,
    endsTurn: false,
  }));

  const compacted: LoopRecord = {
    seq: 2,
    eventID: 'event-2',
    atMs: 2,
    erased: false,
    kind: 'compacted',
    turnID: null,
    requestID: null,
    covers: [],
    unlinked: false,
  };

  expect(collectSeenSources([...ended.slice(0, 1), compacted, ...ended.slice(1)])).toStrictEqual([
    { type: 'skill', id: 'read' },
    { type: 'skill', id: 'shown' },
  ]);
});
