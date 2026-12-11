import { expect, test } from 'bun:test';
import { buildMockCredentialRef } from '@heynixie/credentials/test-utils';
import { buildMockLoopProfile, buildMockRequestStartedRecord } from '@heynixie/models/test-utils';
import { buildLoopResult } from './build-loop-result';

function setupTest() {
  return {
    run: {
      frame: { kind: 'conversation' as const },
      model: { model: 'claude-test-1', profile: 'chat-direct' },
      profile: { profile: buildMockLoopProfile(), credential: buildMockCredentialRef() },
      context: { definitions: () => ({ snapshotHash: 'sha256:test' }) },
      harness: { contextWindow: 200_000 },
    },
  };
}

test('it ends a turn at the model call limit with a limit turn record and names no limit for the task run', () => {
  const ctx = setupTest();

  const result = buildLoopResult(
    {
      run: ctx.run,
      inbox: [],
      records: [
        buildMockRequestStartedRecord({ sequence: 10 }),
        buildMockRequestStartedRecord({ sequence: 12 }),
      ],
    },
    { kind: 'needs_request', openRequest: null },
    { modelCallLimit: 2, isInterrupted: false },
  );

  expect(result).toStrictEqual({
    next: 'wait',
    records: [
      expect.objectContaining({
        kind: 'model.turn_ended',
        payload: expect.objectContaining({ outcome: 'limit', turns: 2 }),
      }),
    ],
    acknowledged: [],
    sessionBoundary: null,
  });
});
