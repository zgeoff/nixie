import { expect, test } from 'bun:test';
import type { LoopRecord } from '../state/types.ts';
import { collectSeenResults } from './collect-seen-results.ts';

test('it collects the sources and marks of results that ran or a gate stopped, after the last compaction and not erased', () => {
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
    marks: [`skills:${id}@1`],
    isPrivate: false,
    isUntraced: false,
    endsTurn: false,
    isUnstarted: false,
  }));

  const compacted: LoopRecord = {
    seq: 2,
    eventID: 'event-2',
    atMs: 2,
    erased: false,
    kind: 'compacted',
    turnID: null,
    requestID: null,
  };

  expect(collectSeenResults([...ended.slice(0, 1), compacted, ...ended.slice(1)])).toStrictEqual({
    seen: [
      { type: 'skill', id: 'read' },
      { type: 'skill', id: 'shown' },
    ],
    seenMarks: ['skills:read@1', 'skills:shown@1'],
  });
});

test('it drops the sources and marks of results before the last renewal', () => {
  const records: LoopRecord[] = [
    {
      seq: 1,
      eventID: 'event-1',
      atMs: 1,
      erased: false,
      kind: 'call-ended',
      turnID: 'turn-1',
      callID: 'call-1',
      outcome: 'done',
      sources: [{ type: 'skill', id: 'before-renewal' }],
      marks: ['skills:before-renewal@1'],
      isPrivate: false,
      isUntraced: false,
      endsTurn: false,
      isUnstarted: false,
    },
    {
      seq: 2,
      eventID: 'event-2',
      atMs: 2,
      erased: false,
      kind: 'renewed',
      reason: 'forget',
      afterMessageID: null,
      sources: [],
    },
    {
      seq: 3,
      eventID: 'event-3',
      atMs: 3,
      erased: false,
      kind: 'call-ended',
      turnID: 'turn-2',
      callID: 'call-3',
      outcome: 'done',
      sources: [{ type: 'skill', id: 'after-renewal' }],
      marks: ['skills:after-renewal@1'],
      isPrivate: false,
      isUntraced: false,
      endsTurn: false,
      isUnstarted: false,
    },
  ];

  expect(collectSeenResults(records)).toStrictEqual({
    seen: [{ type: 'skill', id: 'after-renewal' }],
    seenMarks: ['skills:after-renewal@1'],
  });
});

test("it drops the sources and marks of results in a quiet wake's turn, which the model never sees again", () => {
  const records: LoopRecord[] = [
    {
      seq: 1,
      eventID: 'event-1',
      atMs: 1,
      erased: false,
      kind: 'call-ended',
      turnID: 'woken',
      callID: 'call-1',
      outcome: 'done',
      sources: [{ type: 'skill', id: 'in-quiet-wake' }],
      marks: ['skills:in-quiet-wake@1'],
      isPrivate: false,
      isUntraced: false,
      endsTurn: false,
      isUnstarted: false,
    },
    {
      seq: 2,
      eventID: 'event-2',
      atMs: 2,
      erased: false,
      kind: 'turn-ended',
      turnID: 'woken',
      outcome: 'finished',
      silent: true,
      omitted: true,
    },
  ];

  expect(collectSeenResults(records)).toStrictEqual({ seen: [], seenMarks: [] });
});
