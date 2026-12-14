import { expect, test } from 'bun:test';
import { systemClock } from '@heynixie/clock';
import { createHealthApp } from '@heynixie/ops';
import { SandboxHostError } from '@heynixie/sandbox';
import { ModelAPIError } from '@heynixie/sessions/turn';
import { StepFailedError } from '@heynixie/tasks/runner';
import { buildReadinessChecks } from '../server/build-readiness-checks';
import { buildStartState } from '../utils/build-start-state';
import { makeConversationFailureMarker } from './make-conversation-failure-marker';

function setupTest() {
  const state = buildStartState({ isReady: true, reason: null });

  const app = createHealthApp({
    liveness: {
      database: () => Promise.resolve({ isReady: true, reason: null }),
    },
    ...buildReadinessChecks(state, { read: () => ({ isReady: true, reason: null }) }, systemClock),
    log: () => {},
  });

  return { state, app };
}

test('it marks the conversation turns as failing once its errors in a row reach the limit', () => {
  const state = buildStartState({ isReady: true, reason: null });

  makeConversationFailureMarker(state)({
    taskID: 'conversation',
    stepKey: 'conversation:4',
    errors: 3,
    errorLimit: 3,
    nextState: 'ready',
    retryAt: 1_120_000,
    error: new Error('the provider is overloaded'),
  });

  expect(state.read().turns).toStrictEqual({
    isReady: false,
    reason: 'the last 3 turns failed',
  });
});

test('it names the host code in the mark when the last turn failed at the sandbox host', () => {
  const state = buildStartState({ isReady: true, reason: null });

  makeConversationFailureMarker(state)({
    taskID: 'conversation',
    stepKey: 'conversation:4',
    errors: 3,
    errorLimit: 3,
    nextState: 'ready',
    retryAt: 1_120_000,
    error: new SandboxHostError({
      call: 'wake',
      code: 'RAM_BUDGET_EXCEEDED',
      hostMessage: 'the budget is spent',
    }),
  });

  expect(state.read().turns).toStrictEqual({
    isReady: false,
    reason: 'the last 3 turns failed, the last at the sandbox host with RAM_BUDGET_EXCEEDED',
  });
});

test('it marks the conversation turns as failing at the first turn the model API refused for its credential', () => {
  const state = buildStartState({ isReady: true, reason: null });

  makeConversationFailureMarker(state)({
    taskID: 'conversation',
    stepKey: 'conversation:1',
    errors: 1,
    errorLimit: 3,
    nextState: 'ready',
    retryAt: 1_030_000,
    error: new StepFailedError('Authentication refused', {
      reason: 'model_auth',
      isWaitingForOwner: true,
      records: [],
    }),
  });

  expect(state.read().turns).toStrictEqual({
    isReady: false,
    reason: 'the last turn failed, the last because the model API refused the credential',
  });
});

test('it marks the conversation turns as failing at the first turn that waits for the owner after the model API refused the call', () => {
  const state = buildStartState({ isReady: true, reason: null });

  makeConversationFailureMarker(state)({
    taskID: 'conversation',
    stepKey: 'conversation:1',
    errors: 1,
    errorLimit: 3,
    nextState: 'waiting',
    retryAt: 1_000_000,
    error: new ModelAPIError(
      'quota',
      'API Error: Request rejected (429) · Weekly allowance used up',
      'Claude',
    ),
  });

  expect(state.read().turns).toStrictEqual({
    isReady: false,
    reason: 'the last turn failed, the last because the model API refused the call with quota',
  });
});

test('it names the model API error in the mark once refused calls reach the limit', () => {
  const state = buildStartState({ isReady: true, reason: null });

  makeConversationFailureMarker(state)({
    taskID: 'conversation',
    stepKey: 'conversation:3',
    errors: 3,
    errorLimit: 3,
    nextState: 'ready',
    retryAt: 1_120_000,
    error: new ModelAPIError('overloaded', 'API Error: 529 Overloaded', 'Claude'),
  });

  expect(state.read().turns).toStrictEqual({
    isReady: false,
    reason:
      'the last 3 turns failed, the last because the model API refused the call with overloaded',
  });
});

test('it leaves the conversation turns passing while refused calls that retry on their own stay under the limit', () => {
  const state = buildStartState({ isReady: true, reason: null });

  makeConversationFailureMarker(state)({
    taskID: 'conversation',
    stepKey: 'conversation:1',
    errors: 1,
    errorLimit: 3,
    nextState: 'ready',
    retryAt: 1_030_000,
    error: new ModelAPIError('overloaded', 'API Error: 529 Overloaded', 'Claude'),
  });

  expect(state.read().turns).toStrictEqual({ isReady: true, reason: null });
});

test('it leaves the conversation turns passing while its errors in a row stay under the limit', () => {
  const state = buildStartState({ isReady: true, reason: null });

  makeConversationFailureMarker(state)({
    taskID: 'conversation',
    stepKey: 'conversation:3',
    errors: 2,
    errorLimit: 3,
    nextState: 'ready',
    retryAt: 1_060_000,
    error: new Error('the provider is overloaded'),
  });

  expect(state.read().turns).toStrictEqual({ isReady: true, reason: null });
});

test("it leaves the conversation turns passing when another task's errors reach the limit", () => {
  const state = buildStartState({ isReady: true, reason: null });

  makeConversationFailureMarker(state)({
    taskID: 'sweeper',
    stepKey: 'sweeper:9',
    errors: 3,
    errorLimit: 3,
    nextState: 'failed',
    retryAt: 1_030_000,
    error: new Error('the provider is overloaded'),
  });

  expect(state.read().turns).toStrictEqual({ isReady: true, reason: null });
});

test('it keeps readiness at 200 and shows the failing turns in its advisory parts after the error limit', async () => {
  const ctx = setupTest();

  ctx.state.update({
    definitions: { isReady: true, reason: null },
    images: { isReady: true, reason: null },
    conversation: { isReady: true, reason: null },
    areRunnersStarted: true,
    backups: { state: 'off' },
  });

  makeConversationFailureMarker(ctx.state)({
    taskID: 'conversation',
    stepKey: 'conversation:7',
    errors: 3,
    errorLimit: 3,
    nextState: 'ready',
    retryAt: 1_120_000,
    error: new SandboxHostError({
      call: 'wake',
      code: 'RAM_BUDGET_EXCEEDED',
      hostMessage: 'the budget is spent',
    }),
  });

  const response = await ctx.app.handle(new Request('http://nixie/health/ready'));
  const body = await response.json();

  expect(response.status).toBe(200);

  expect(body).toStrictEqual({
    status: 'ready',
    parts: {
      database: { isReady: true, reason: null },
      definitions: { isReady: true, reason: null },
    },
    dependencies: {
      imp_host: { isReady: true, reason: null },
      conversation_imp: { isReady: true, reason: null },
      disk: { isReady: true, reason: null },
      backups: { isReady: true, reason: null },
    },
    advisory: {
      conversation_turns: {
        isReady: false,
        reason: 'the last 3 turns failed, the last at the sandbox host with RAM_BUDGET_EXCEEDED',
      },
    },
  });
});

test('it reports the conversation turns as not ready on readiness after one turn the model API refused for its credential', async () => {
  const ctx = setupTest();

  ctx.state.update({
    definitions: { isReady: true, reason: null },
    images: { isReady: true, reason: null },
    conversation: { isReady: true, reason: null },
    areRunnersStarted: true,
    backups: { state: 'off' },
  });

  makeConversationFailureMarker(ctx.state)({
    taskID: 'conversation',
    stepKey: 'conversation:1',
    errors: 1,
    errorLimit: 3,
    nextState: 'ready',
    retryAt: 1_030_000,
    error: new StepFailedError('Authentication refused', {
      reason: 'model_auth',
      isWaitingForOwner: true,
      records: [],
    }),
  });

  const response = await ctx.app.handle(new Request('http://nixie/health/ready'));
  const body = await response.json();

  expect(response.status).toBe(200);

  expect(body).toStrictEqual({
    status: 'ready',
    parts: {
      database: { isReady: true, reason: null },
      definitions: { isReady: true, reason: null },
    },
    dependencies: {
      imp_host: { isReady: true, reason: null },
      conversation_imp: { isReady: true, reason: null },
      disk: { isReady: true, reason: null },
      backups: { isReady: true, reason: null },
    },
    advisory: {
      conversation_turns: {
        isReady: false,
        reason: 'the last turn failed, the last because the model API refused the credential',
      },
    },
  });
});
