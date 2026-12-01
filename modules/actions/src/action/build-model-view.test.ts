import { expect, test } from 'bun:test';
import { buildModelView } from './build-model-view';

test('it shows a done action with the connector result', () => {
  const view = buildModelView(
    {
      action_id: 'action-1',
      status: 'done',
      reason: null,
      outcome_sequence: 9,
      isCancelled: false,
    },
    {
      sequence: 9,
      recordedAt: new Date(0),
      kind: 'action.outcome',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'task-1',
      stepKey: null,
      parent: null,
      contentSource: null,
      decision: null,
      promptCause: null,
      approval: null,
      payload: { actionID: 'action-1', status: 'done', attempt: 1, reason: null },
      erasable: { status: 'readable', fields: { result: { messageID: 'm-1' } } },
    },
    { ownerName: 'Robin' },
  );

  expect(view).toStrictEqual({
    status: 'done',
    actionID: 'action-1',
    result: { messageID: 'm-1' },
  });
});

test('it shows a done action whose result was forgotten with no result', () => {
  const view = buildModelView(
    {
      action_id: 'action-1',
      status: 'done',
      reason: null,
      outcome_sequence: 9,
      isCancelled: false,
    },
    {
      sequence: 9,
      recordedAt: new Date(0),
      kind: 'action.outcome',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'task-1',
      stepKey: null,
      parent: null,
      contentSource: null,
      decision: null,
      promptCause: null,
      approval: null,
      payload: { actionID: 'action-1', status: 'done', attempt: 1, reason: null },
      erasable: { status: 'shredded' },
    },
    { ownerName: 'Robin' },
  );

  expect(view).toStrictEqual({ status: 'done', actionID: 'action-1', result: null });
});

test('it shows a failed action with the provider reason', () => {
  const view = buildModelView(
    {
      action_id: 'action-1',
      status: 'failed',
      reason: 'refused',
      outcome_sequence: 9,
      isCancelled: false,
    },
    {
      sequence: 9,
      recordedAt: new Date(0),
      kind: 'action.outcome',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'task-1',
      stepKey: null,
      parent: null,
      contentSource: null,
      decision: null,
      promptCause: null,
      approval: null,
      payload: { actionID: 'action-1', status: 'failed', attempt: 1, reason: 'refused' },
      erasable: { status: 'readable', fields: { message: 'no such recipient' } },
    },
    { ownerName: 'Robin' },
  );

  expect(view).toStrictEqual({
    status: 'failed',
    actionID: 'action-1',
    reason: 'no such recipient',
  });
});

test('it shows a failed action with no provider text by its reason code', () => {
  const view = buildModelView(
    {
      action_id: 'action-1',
      status: 'failed',
      reason: 'unknown_tool',
      outcome_sequence: 9,
      isCancelled: false,
    },
    null,
    { ownerName: 'Robin' },
  );

  expect(view).toStrictEqual({ status: 'failed', actionID: 'action-1', reason: 'unknown_tool' });
});

test('it shows a pending action as queued under its ID', () => {
  const view = buildModelView(
    {
      action_id: 'action-1',
      status: 'pending',
      reason: null,
      outcome_sequence: 9,
      isCancelled: false,
    },
    null,
    { ownerName: 'Robin' },
  );

  expect(view).toStrictEqual({
    status: 'pending',
    actionID: 'action-1',
    message: 'queued as `action-1`',
  });
});

test('it shows an unknown action that reached the owner as a question put to the owner by name', () => {
  const view = buildModelView(
    {
      action_id: 'action-1',
      status: 'unknown',
      reason: 'attempt_without_result',
      outcome_sequence: 9,
      isCancelled: false,
    },
    null,
    { ownerName: 'Robin' },
  );

  expect(view).toStrictEqual({
    status: 'unknown',
    actionID: 'action-1',
    message: 'Robin was asked whether this happened',
  });
});

test('it capitalises the owner name that starts the message of an unknown outcome', () => {
  const view = buildModelView(
    {
      action_id: 'action-1',
      status: 'unknown',
      reason: 'attempt_without_result',
      outcome_sequence: 9,
      isCancelled: false,
    },
    null,
    { ownerName: 'your human' },
  );

  expect(view).toStrictEqual({
    status: 'unknown',
    actionID: 'action-1',
    message: 'Your human was asked whether this happened',
  });
});

test('it shows an unknown action that nixie still reconciles as pending', () => {
  const view = buildModelView(
    {
      action_id: 'action-1',
      status: 'unknown',
      reason: 'ambiguous',
      outcome_sequence: null,
      isCancelled: false,
    },
    null,
    { ownerName: 'Robin' },
  );

  expect(view).toStrictEqual({
    status: 'pending',
    actionID: 'action-1',
    message: 'queued as `action-1`',
  });
});

test('it shows a cancelled action as cancelled unsent by a stop, never as queued', () => {
  const view = buildModelView(
    {
      action_id: 'action-1',
      status: 'pending',
      reason: null,
      outcome_sequence: 9,
      isCancelled: true,
    },
    null,
    { ownerName: 'Robin' },
  );

  expect(view).toStrictEqual({
    status: 'cancelled',
    actionID: 'action-1',
    message: 'the task was stopped before it ran',
  });
});
