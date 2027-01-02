import { expect, test } from 'bun:test';
import { buildMockTranscriptRecord } from '../test-utils/build-mock-transcript-record.ts';
import { collectTurnParts } from './collect-turn-parts.ts';

test('it times each request, each tool and what passed around them, in order', () => {
  const records = [
    buildMockTranscriptRecord({ eventID: 'a', atMs: 1000 }),
    buildMockTranscriptRecord({
      eventID: 'b',
      atMs: 1100,
      kind: 'request-started',
      detail: { requestID: 'first', purpose: 'turn' },
    }),
    buildMockTranscriptRecord({
      eventID: 'c',
      atMs: 4100,
      kind: 'message',
      detail: { requestID: 'first', toolUses: [{ id: 'use-1', name: 'check_soil' }] },
    }),
    buildMockTranscriptRecord({
      eventID: 'd',
      atMs: 4200,
      kind: 'tool-use-started',
      detail: { toolUseID: 'use-1', name: 'check_soil' },
    }),
    buildMockTranscriptRecord({
      eventID: 'e',
      atMs: 4700,
      kind: 'tool-use-ended',
      detail: { toolUseID: 'use-1', outcome: 'failed', actionID: 'action-1' },
    }),
    buildMockTranscriptRecord({
      eventID: 'f',
      atMs: 4800,
      kind: 'request-started',
      detail: { requestID: 'second', purpose: 'turn' },
    }),
    buildMockTranscriptRecord({
      eventID: 'g',
      atMs: 5000,
      kind: 'request-ended',
      detail: { requestID: 'second', outcome: 'failed' },
    }),
  ];

  const turn = { turnID: 'turn-1', startedAtMs: 1000, endedAtMs: 5300 };
  const other = { kind: 'other', outcome: 'done', actionID: null, name: 'Other' } as const;

  expect(collectTurnParts(records, turn)).toStrictEqual([
    { ...other, key: 'after-1000', durationMs: 100 },
    { kind: 'model', key: 'b', durationMs: 3000, outcome: 'done', actionID: null, name: 'Model' },
    { ...other, key: 'after-4100', durationMs: 100 },
    {
      kind: 'tool',
      key: 'd',
      durationMs: 500,
      outcome: 'failed',
      actionID: 'action-1',
      name: 'check_soil',
    },
    { ...other, key: 'after-4700', durationMs: 100 },
    { kind: 'model', key: 'f', durationMs: 200, outcome: 'failed', actionID: null, name: 'Model' },
    { ...other, key: 'after-5000', durationMs: 300 },
  ]);
});

test('it leaves out a part with no recorded start or end, and every other turn', () => {
  const records = [
    buildMockTranscriptRecord({
      eventID: 'a',
      kind: 'tool-use-ended',
      detail: { toolUseID: 'use-1', outcome: 'invalid' },
    }),
    buildMockTranscriptRecord({
      eventID: 'b',
      kind: 'request-started',
      detail: { requestID: 'cut', purpose: 'turn' },
    }),
    buildMockTranscriptRecord({
      eventID: 'c',
      kind: 'request-started',
      turnID: 'turn-2',
      detail: { requestID: 'other', purpose: 'turn' },
    }),
    buildMockTranscriptRecord({
      eventID: 'd',
      kind: 'message',
      turnID: 'turn-2',
      detail: { requestID: 'other', toolUses: [] },
    }),
  ];

  expect(
    collectTurnParts(records, { turnID: 'turn-1', startedAtMs: 1000, endedAtMs: 9000 }),
  ).toStrictEqual([]);
});

test('it times a tool ID that a later answer uses again on its own', () => {
  const use = { toolUseID: 'same', name: 'tool_search' };

  const records = [
    buildMockTranscriptRecord({ eventID: 'a', atMs: 10, kind: 'tool-use-started', detail: use }),
    buildMockTranscriptRecord({
      eventID: 'b',
      atMs: 30,
      kind: 'tool-use-ended',
      detail: { toolUseID: 'same', outcome: 'done' },
    }),
    buildMockTranscriptRecord({ eventID: 'c', atMs: 50, kind: 'tool-use-started', detail: use }),
    buildMockTranscriptRecord({
      eventID: 'd',
      atMs: 55,
      kind: 'tool-use-ended',
      detail: { toolUseID: 'same', outcome: 'done' },
    }),
  ];

  const parts = collectTurnParts(records, { turnID: 'turn-1', startedAtMs: 10, endedAtMs: 55 });

  expect(parts.map((part) => part.durationMs)).toStrictEqual([20, 20, 5]);
});
