import { expect, test } from 'bun:test';
import type { LoopRecord } from '../state/types.ts';
import { collectSeenResults } from './collect-seen-results.ts';

test('it collects the sources and shown items of results that ran or a gate stopped, after the last compaction and not erased', () => {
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
    kind: 'tool-use-ended',
    turnID: 'turn',
    toolUseID: `call-${String(seq)}`,
    outcome,
    sources: [{ type: 'skill', id }],
    shownItems: [`skills:${id}@1`],
    loads: [],
    isUntraced: false,
    endsTurn: false,
    hasChanged: false,
  }));

  const compacted: LoopRecord = {
    seq: 2,
    eventID: 'event-2',
    atMs: 2,
    erased: false,
    kind: 'compacted',
    zone: null,
    turnID: null,
    requestID: null,
  };

  expect(collectSeenResults([...ended.slice(0, 1), compacted, ...ended.slice(1)])).toStrictEqual({
    seen: [
      { type: 'skill', id: 'read' },
      { type: 'skill', id: 'shown' },
    ],
    seenItems: ['skills:read@1', 'skills:shown@1'],
  });
});

test('it withholds items between calls even when the reply that asked for both was erased', () => {
  const records: LoopRecord[] = [
    {
      seq: 1,
      eventID: 'event-1',
      atMs: 1,
      erased: true,
      kind: 'message',
      turnID: 'turn',
      requestID: 'request',
      stop: 'tool_uses',
      toolUses: [
        { id: 'read', name: 'execute' },
        { id: 'write', name: 'execute' },
      ],
      contextTokens: null,
      reply: { type: 'chat.message', id: 'reply' },
    },
    {
      seq: 2,
      eventID: 'event-2',
      atMs: 2,
      erased: false,
      kind: 'tool-use-ended',
      turnID: 'turn',
      toolUseID: 'read',
      outcome: 'done',
      sources: [{ type: 'script', id: 'read' }],
      shownItems: ['skills:garden@1'],
      loads: [],
      isUntraced: false,
      endsTurn: false,
      hasChanged: false,
    },
  ];

  expect(collectSeenResults(records)).toStrictEqual({
    seen: [{ type: 'script', id: 'read' }],
    seenItems: [],
  });
});

test('it drops the sources and shown items of results before the last renewal', () => {
  const records: LoopRecord[] = [
    {
      seq: 1,
      eventID: 'event-1',
      atMs: 1,
      erased: false,
      kind: 'tool-use-ended',
      turnID: 'turn-1',
      toolUseID: 'call-1',
      outcome: 'done',
      sources: [{ type: 'skill', id: 'before-renewal' }],
      shownItems: ['skills:before-renewal@1'],
      loads: [],
      isUntraced: false,
      endsTurn: false,
      hasChanged: false,
    },
    {
      seq: 2,
      eventID: 'event-2',
      atMs: 2,
      erased: false,
      kind: 'renewed',
      zone: 'UTC',
      reason: 'forget',
      afterMessageID: null,
      sources: [],
    },
    {
      seq: 3,
      eventID: 'event-3',
      atMs: 3,
      erased: false,
      kind: 'tool-use-ended',
      turnID: 'turn-2',
      toolUseID: 'call-3',
      outcome: 'done',
      sources: [{ type: 'skill', id: 'after-renewal' }],
      shownItems: ['skills:after-renewal@1'],
      loads: [],
      isUntraced: false,
      endsTurn: false,
      hasChanged: false,
    },
  ];

  expect(collectSeenResults(records)).toStrictEqual({
    seen: [{ type: 'skill', id: 'after-renewal' }],
    seenItems: ['skills:after-renewal@1'],
  });
});

test('it keeps the sources and shown items of the open turn that a renewal moved to another model', () => {
  const records: LoopRecord[] = [
    {
      seq: 1,
      eventID: 'event-1',
      atMs: 1,
      erased: false,
      kind: 'input',
      zone: 'UTC',
      turnID: 'turn-1',
      wake: false,
      messageID: 'm-1',
      source: { type: 'chat.message', id: 'm-1' },
      sentAtMs: 1,
    },
    {
      seq: 2,
      eventID: 'event-2',
      atMs: 2,
      erased: false,
      kind: 'tool-use-ended',
      turnID: 'turn-1',
      toolUseID: 'call-1',
      outcome: 'done',
      sources: [{ type: 'skill', id: 'before-the-move' }],
      shownItems: ['skills:before-the-move@1'],
      loads: [],
      isUntraced: false,
      endsTurn: false,
      hasChanged: false,
    },
    {
      seq: 3,
      eventID: 'event-3',
      atMs: 3,
      erased: false,
      kind: 'renewed',
      zone: 'UTC',
      reason: 'model',
      afterMessageID: null,
      sources: [],
    },
  ];

  expect(collectSeenResults(records)).toStrictEqual({
    seen: [{ type: 'skill', id: 'before-the-move' }],
    seenItems: ['skills:before-the-move@1'],
  });
});

test("it drops the sources and shown items of results in a quiet wake's turn, which the model never sees again", () => {
  const records: LoopRecord[] = [
    {
      seq: 1,
      eventID: 'event-1',
      atMs: 1,
      erased: false,
      kind: 'tool-use-ended',
      turnID: 'woken',
      toolUseID: 'call-1',
      outcome: 'done',
      sources: [{ type: 'skill', id: 'in-quiet-wake' }],
      shownItems: ['skills:in-quiet-wake@1'],
      loads: [],
      isUntraced: false,
      endsTurn: false,
      hasChanged: false,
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

  expect(collectSeenResults(records)).toStrictEqual({ seen: [], seenItems: [] });
});
