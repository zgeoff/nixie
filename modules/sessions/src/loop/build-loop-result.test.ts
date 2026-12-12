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
    sessionBoundary: '{"harness":"loop"}',
  });
});

test('it marks the turn as open when the turn goes on past the step, and writes no turn record', () => {
  const ctx = setupTest();

  const result = buildLoopResult(
    {
      run: ctx.run,
      inbox: [],
      records: [buildMockRequestStartedRecord({ sequence: 10 })],
    },
    { kind: 'open_round', message: 11, calls: [] },
    { modelCallLimit: 2, isInterrupted: false },
  );

  expect(result).toStrictEqual({
    next: 'continue',
    isTurnOpen: true,
    records: [],
    acknowledged: [],
    sessionBoundary: '{"harness":"loop"}',
  });
});

test('it leaves the turn unmarked when an interrupt cuts a task turn, which ends it', () => {
  const ctx = setupTest();

  const result = buildLoopResult(
    {
      run: {
        ...ctx.run,
        frame: { kind: 'task' as const, startedBy: 'conversation', report: 'wake' as const },
      },
      inbox: [],
      records: [buildMockRequestStartedRecord({ sequence: 10 })],
    },
    { kind: 'needs_request', openRequest: null },
    { modelCallLimit: null, isInterrupted: true },
  );

  expect(result).toStrictEqual({
    next: 'continue',
    records: [
      expect.objectContaining({
        kind: 'model.turn_ended',
        payload: expect.objectContaining({ outcome: 'interrupted', isInterrupted: true }),
      }),
    ],
    acknowledged: [],
    sessionBoundary: '{"harness":"loop"}',
  });
});
