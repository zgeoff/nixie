import { expect, test } from 'bun:test';
import { findTurnTrouble } from './find-turn-trouble.ts';
import { buildMockTranscriptRecord } from './test-utils/build-mock-transcript-record.ts';

function setupTest() {
  return {
    input: buildMockTranscriptRecord({ kind: 'input' }),
    failedTurn: buildMockTranscriptRecord({
      eventID: 'event-failed',
      kind: 'turn-ended',
      detail: { outcome: 'failed' },
    }),
    finishedTurn: buildMockTranscriptRecord({
      kind: 'turn-ended',
      detail: { outcome: 'finished' },
    }),
    failedSummary: buildMockTranscriptRecord({
      kind: 'request-ended',
      detail: { purpose: 'compaction', outcome: 'failed', error: 'overloaded' },
    }),
    cutSummary: buildMockTranscriptRecord({
      kind: 'request-ended',
      detail: { purpose: 'compaction', outcome: 'interrupted', error: null },
    }),
    failedRequest: buildMockTranscriptRecord({
      kind: 'request-ended',
      detail: { purpose: 'turn', outcome: 'failed', error: 'overloaded' },
    }),
    compacted: buildMockTranscriptRecord({ kind: 'compacted' }),
    renewed: buildMockTranscriptRecord({ kind: 'renewed' }),
    startedFresh: buildMockTranscriptRecord({ kind: 'cleared', detail: { reason: 'fresh' } }),
    clearedToRebuild: buildMockTranscriptRecord({ kind: 'cleared', detail: { reason: 'forget' } }),
  };
}

test('it finds a failed turn that nothing followed', () => {
  const ctx = setupTest();

  expect(findTurnTrouble([ctx.input, ctx.failedRequest, ctx.failedTurn])).toStrictEqual({
    failedTurnEventID: 'event-failed',
    failedSummaries: 0,
  });
});

test('it forgets a failed turn once another begins', () => {
  const ctx = setupTest();

  expect(findTurnTrouble([ctx.input, ctx.failedTurn, ctx.input])).toStrictEqual({
    failedTurnEventID: null,
    failedSummaries: 0,
  });
});

test('it counts each summary that failed in a row, across turns, and none that was cut', () => {
  const ctx = setupTest();

  const records = [
    ctx.input,
    ctx.failedSummary,
    ctx.cutSummary,
    buildMockTranscriptRecord({
      kind: 'request-ended',
      detail: { purpose: 'compaction', outcome: 'failed', error: 'auth' },
    }),
    ctx.finishedTurn,
    ctx.input,
    ctx.failedSummary,
  ];

  expect(findTurnTrouble(records)).toStrictEqual({ failedTurnEventID: null, failedSummaries: 2 });
});

test.each(['compacted', 'renewed'] as const)(
  'it counts no summary that failed before the transcript was %s',
  (rebuilt) => {
    const ctx = setupTest();

    expect(findTurnTrouble([ctx.failedSummary, ctx[rebuilt]])).toStrictEqual({
      failedTurnEventID: null,
      failedSummaries: 0,
    });
  },
);

test('it finds nothing that failed before the newest fresh start', () => {
  const ctx = setupTest();
  const records = [ctx.input, ctx.failedSummary, ctx.failedTurn, ctx.startedFresh];

  expect(findTurnTrouble(records)).toStrictEqual({ failedTurnEventID: null, failedSummaries: 0 });
});

test('it finds a turn that failed after the newest fresh start', () => {
  const ctx = setupTest();
  const records = [ctx.input, ctx.startedFresh, ctx.failedTurn];

  expect(findTurnTrouble(records)).toStrictEqual({
    failedTurnEventID: 'event-failed',
    failedSummaries: 0,
  });
});

test('it still finds a failed turn in an older transcript that recorded a clear after a forget', () => {
  const ctx = setupTest();
  const records = [ctx.input, ctx.failedTurn, ctx.clearedToRebuild];

  expect(findTurnTrouble(records)).toStrictEqual({
    failedTurnEventID: 'event-failed',
    failedSummaries: 0,
  });
});
