import { expect, onTestFinished, test } from 'bun:test';
import { buildMockLogRecord } from '@heynixie/log/test-utils';
import { buildMockSessionInvalidatedRecord } from '@heynixie/models/test-utils';
import { messageRecordKinds } from './message-record-kinds';
import type { RecordLookups } from './to-contract-record';
import { toContractRecord } from './to-contract-record';

function setupTest() {
  const noLookups: RecordLookups = {
    actions: new Map(),
    cancelledActionIDs: new Set(),
    definitionNotices: new Map(),
    placeNarrowings: new Map(),
    proposals: new Map(),
    removedSequences: new Set(),
    expiredSequences: new Set<number>(),
    stopCancelledActions: new Map(),
    reminders: new Map(),
    taskDirectory: [],
    voidedReplies: new Map(),
  };

  return { noLookups };
}

test('it carries your message with its text and spans', () => {
  const record = buildMockLogRecord({
    sequence: 7,
    recordedAt: new Date('2026-10-10T12:00:00Z'),
    kind: 'owner_message',
    thread: 'conversation',
    contentSource: 'owner',
    payload: { clientMessageId: '0b9d8f0e-6f1c-4d2a-9b7e-3c5a1d2e4f60', spans: 'as_sent' },
    erasable: {
      status: 'readable',
      fields: { text: 'hello', spans: [{ start: 0, end: 5, source: 'typed' }] },
    },
  });

  expect(toContractRecord(record)).toStrictEqual({
    kind: 'owner_message',
    message: {
      clientMessageId: '0b9d8f0e-6f1c-4d2a-9b7e-3c5a1d2e4f60',
      spans: [{ start: 0, end: 5, source: 'typed' }],
      text: 'hello',
    },
    recordedAt: new Date('2026-10-10T12:00:00Z'),
    sequence: 7,
    thread: 'conversation',
  });
});

test('it carries the reason of a handover ask while it is readable', () => {
  const record = buildMockLogRecord({
    sequence: 9,
    recordedAt: new Date('2026-10-10T12:00:00Z'),
    kind: 'computer.handover_asked',
    thread: 'conversation',
    payload: { shortID: 'k3vq8m2xpa' },
    erasable: { status: 'readable', fields: { reason: 'itch.io asks for a CAPTCHA' } },
  });

  expect(toContractRecord(record)).toStrictEqual({
    kind: 'computer.handover_asked',
    handover: { reason: 'itch.io asks for a CAPTCHA' },
    recordedAt: new Date('2026-10-10T12:00:00Z'),
    sequence: 9,
    thread: 'conversation',
  });
});

test('it carries a handover ask with no reason once the reason is forgotten', () => {
  const record = buildMockLogRecord({
    sequence: 9,
    recordedAt: new Date('2026-10-10T12:00:00Z'),
    kind: 'computer.handover_asked',
    thread: 'conversation',
    payload: { shortID: 'k3vq8m2xpa' },
    erasable: { status: 'shredded' },
  });

  expect(toContractRecord(record)).toMatchObject({ handover: {} });
});

test('it carries the model reply with its text', () => {
  const record = buildMockLogRecord({
    sequence: 9,
    recordedAt: new Date('2026-10-10T12:00:01Z'),
    kind: 'model.reply',
    thread: 'conversation',
    payload: { model: 'claude-test-1', profile: 'chat-direct' },
    erasable: { status: 'readable', fields: { text: 'Hello.' } },
  });

  expect(toContractRecord(record)).toStrictEqual({
    kind: 'model.reply',
    message: { text: 'Hello.' },
    recordedAt: new Date('2026-10-10T12:00:01Z'),
    sequence: 9,
    thread: 'conversation',
  });
});

test('it marks a model reply that stands whatever becomes of its step as kept', () => {
  const ctx = setupTest();

  const record = buildMockLogRecord({
    sequence: 9,
    recordedAt: new Date('2026-10-10T12:00:01Z'),
    kind: 'model.reply',
    thread: 'conversation',
    payload: { model: 'claude-test-1', profile: 'loop-test', messageID: 'm-1', isKept: true },
    erasable: { status: 'readable', fields: { text: 'The beans go in the east bed.' } },
  });

  expect(toContractRecord(record, ctx.noLookups)).toStrictEqual({
    kind: 'model.reply',
    message: { isKept: true, text: 'The beans go in the east bed.' },
    recordedAt: new Date('2026-10-10T12:00:01Z'),
    sequence: 9,
    thread: 'conversation',
  });
});

test.each(['task_end' as const, 'transcript' as const])(
  'it carries the scope %s of an invalidation',
  (scope) => {
    const ctx = setupTest();
    const record = buildMockSessionInvalidatedRecord({ sequence: 14, scope });

    expect(toContractRecord(record, ctx.noLookups)).toStrictEqual({
      invalidation: { scope },
      kind: 'model.session_invalidated',
      recordedAt: expect.any(Date),
      sequence: 14,
      thread: 'conversation',
    });
  },
);

test('it carries no invalidation for an invalidation that a forget wrote with no scope', () => {
  const ctx = setupTest();
  const record = buildMockSessionInvalidatedRecord({ sequence: 14 });

  expect(toContractRecord(record, ctx.noLookups)).toStrictEqual({
    kind: 'model.session_invalidated',
    recordedAt: expect.any(Date),
    sequence: 14,
    thread: 'conversation',
  });
});

test('it carries the text of a kind that a feature added as a message kind', () => {
  messageRecordKinds.set(['session_kept']);

  onTestFinished(() => {
    messageRecordKinds.set([]);
  });

  const record = buildMockLogRecord({
    sequence: 11,
    recordedAt: new Date('2026-10-10T12:00:02Z'),
    kind: 'session_kept',
    thread: 'other-task-1',
    payload: {},
    erasable: { status: 'readable', fields: { text: 'Kept going.' } },
  });

  expect(toContractRecord(record)).toStrictEqual({
    kind: 'session_kept',
    message: { text: 'Kept going.' },
    recordedAt: new Date('2026-10-10T12:00:02Z'),
    sequence: 11,
    thread: 'other-task-1',
  });
});

test('it carries no message for a kind that no feature added', () => {
  const record = buildMockLogRecord({
    sequence: 11,
    recordedAt: new Date('2026-10-10T12:00:02Z'),
    kind: 'session_kept',
    thread: 'other-task-1',
    payload: {},
    erasable: { status: 'readable', fields: { text: 'Kept going.' } },
  });

  expect(toContractRecord(record)).toStrictEqual({
    kind: 'session_kept',
    recordedAt: new Date('2026-10-10T12:00:02Z'),
    sequence: 11,
    thread: 'other-task-1',
  });
});

test('it keeps a forgotten message in place with no text', () => {
  const record = buildMockLogRecord({
    sequence: 7,
    recordedAt: new Date('2026-10-10T12:00:00Z'),
    kind: 'owner_message',
    thread: 'conversation',
    contentSource: 'owner',
    payload: { clientMessageId: '0b9d8f0e-6f1c-4d2a-9b7e-3c5a1d2e4f60', spans: 'as_sent' },
    erasable: { status: 'shredded' },
  });

  expect(toContractRecord(record)).toStrictEqual({
    kind: 'owner_message',
    recordedAt: new Date('2026-10-10T12:00:00Z'),
    sequence: 7,
    thread: 'conversation',
  });
});

test('it carries the sequence of the message or reply that a forget names', () => {
  const record = buildMockLogRecord({
    sequence: 12,
    recordedAt: new Date('2026-10-10T12:00:05Z'),
    kind: 'record.forgotten',
    thread: 'conversation',
    payload: { recordSequence: 7 },
  });

  expect(toContractRecord(record)).toStrictEqual({
    forget: { sequence: 7 },
    kind: 'record.forgotten',
    recordedAt: new Date('2026-10-10T12:00:05Z'),
    sequence: 12,
    thread: 'conversation',
  });
});

test('it carries no message text for a record of another kind', () => {
  const record = buildMockLogRecord({
    sequence: 3,
    recordedAt: new Date('2026-10-10T12:00:00Z'),
    kind: 'task.created',
    thread: 'task-1',
    payload: { taskID: 'task-1' },
    erasable: { status: 'readable', fields: { text: 'a brief' } },
  });

  expect(toContractRecord(record)).toStrictEqual({
    kind: 'task.created',
    recordedAt: new Date('2026-10-10T12:00:00Z'),
    sequence: 3,
    task: { taskID: 'task-1' },
    thread: 'task-1',
  });
});

test('it names the task and the step of a step record', () => {
  expect(
    toContractRecord({
      sequence: 4,
      recordedAt: new Date('2026-10-10T12:00:00Z'),
      kind: 'task.step_started',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      stepKey: null,
      parent: null,
      contentSource: null,
      decision: null,
      promptCause: null,
      approval: null,
      payload: { taskID: 'conversation', stepKey: 'step-2' },
      erasable: { status: 'none' },
    }),
  ).toStrictEqual({
    kind: 'task.step_started',
    recordedAt: new Date('2026-10-10T12:00:00Z'),
    sequence: 4,
    task: { stepKey: 'step-2', taskID: 'conversation' },
    thread: 'conversation',
  });
});

test('it names the step of a commit and the last record the step read', () => {
  expect(
    toContractRecord({
      sequence: 9,
      recordedAt: new Date('2026-10-10T12:00:03Z'),
      kind: 'task.step_committed',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      stepKey: 'step-2',
      parent: null,
      contentSource: null,
      decision: null,
      promptCause: null,
      approval: null,
      payload: {
        taskID: 'conversation',
        nextState: 'waiting',
        readCursor: 8,
        sessionBoundary: null,
        timers: [],
      },
      erasable: { status: 'none' },
    }),
  ).toStrictEqual({
    kind: 'task.step_committed',
    recordedAt: new Date('2026-10-10T12:00:03Z'),
    sequence: 9,
    task: { readCursor: 8, stepKey: 'step-2', taskID: 'conversation' },
    thread: 'conversation',
  });
});

test('it carries the error of a failed step', () => {
  const record = buildMockLogRecord({
    sequence: 12,
    recordedAt: new Date('2026-10-10T12:00:04Z'),
    kind: 'task.step_errored',
    thread: 'conversation',
    payload: {
      taskID: 'conversation',
      stepKey: 'conversation:4',
      nextState: 'ready',
      errors: 1,
      claimableAt: 1_000_000,
    },
    erasable: { status: 'readable', fields: { message: 'the model profile is unreachable' } },
  });

  expect(toContractRecord(record)).toStrictEqual({
    kind: 'task.step_errored',
    recordedAt: new Date('2026-10-10T12:00:04Z'),
    sequence: 12,
    task: {
      error: 'the model profile is unreachable',
      errors: 1,
      retryAt: new Date(1_000_000),
      stepKey: 'conversation:4',
      taskID: 'conversation',
    },
    thread: 'conversation',
  });
});

test('it carries the errors in a row, the error limit and the retry time of a failed step', () => {
  const record = buildMockLogRecord({
    sequence: 14,
    recordedAt: new Date('2026-10-10T12:00:04Z'),
    kind: 'task.step_errored',
    thread: 'conversation',
    payload: {
      taskID: 'conversation',
      stepKey: 'conversation:4',
      nextState: 'ready',
      errors: 4,
      errorLimit: 3,
      claimableAt: Date.parse('2026-10-10T12:04:04Z'),
    },
    erasable: { status: 'shredded' },
  });

  expect(toContractRecord(record)?.task).toStrictEqual({
    errorLimit: 3,
    errors: 4,
    retryAt: new Date('2026-10-10T12:04:04Z'),
    stepKey: 'conversation:4',
    taskID: 'conversation',
  });
});

test('it carries the reason and the cause text of a failed step that waits for a retry', () => {
  const record = buildMockLogRecord({
    sequence: 15,
    recordedAt: new Date('2026-10-10T12:00:04Z'),
    kind: 'task.step_errored',
    thread: 'conversation',
    payload: {
      taskID: 'conversation',
      stepKey: 'conversation:5',
      nextState: 'waiting',
      errors: 1,
      errorLimit: 3,
      reason: 'model_api.quota',
      cause: 'Plum quota reached',
      claimableAt: Date.parse('2026-10-10T12:00:04Z'),
    },
    erasable: { status: 'shredded' },
  });

  expect(toContractRecord(record)?.task).toStrictEqual({
    cause: 'Plum quota reached',
    errorLimit: 3,
    errors: 1,
    isWaitingForRetry: true,
    reason: 'model_api.quota',
    retryAt: new Date('2026-10-10T12:00:04Z'),
    stepKey: 'conversation:5',
    taskID: 'conversation',
  });
});

test('it keeps a failed step whose error is forgotten with its task and step', () => {
  const record = buildMockLogRecord({
    sequence: 12,
    recordedAt: new Date('2026-10-10T12:00:04Z'),
    kind: 'task.step_errored',
    thread: 'conversation',
    payload: {
      taskID: 'conversation',
      stepKey: 'conversation:4',
      nextState: 'ready',
      errors: 1,
      claimableAt: 1_000_000,
    },
    erasable: { status: 'shredded' },
  });

  expect(toContractRecord(record)).toStrictEqual({
    kind: 'task.step_errored',
    recordedAt: new Date('2026-10-10T12:00:04Z'),
    sequence: 12,
    task: {
      errors: 1,
      retryAt: new Date(1_000_000),
      stepKey: 'conversation:4',
      taskID: 'conversation',
    },
    thread: 'conversation',
  });
});

test('it carries no error for a task record of another kind', () => {
  const record = buildMockLogRecord({
    sequence: 3,
    recordedAt: new Date('2026-10-10T12:00:00Z'),
    kind: 'task.created',
    thread: 'task-1',
    payload: { taskID: 'task-1' },
    erasable: { status: 'readable', fields: { message: 'a brief' } },
  });

  expect(toContractRecord(record)).toStrictEqual({
    kind: 'task.created',
    recordedAt: new Date('2026-10-10T12:00:00Z'),
    sequence: 3,
    task: { taskID: 'task-1' },
    thread: 'task-1',
  });
});

test('it carries a tool call with its tool and input', () => {
  expect(
    toContractRecord({
      sequence: 5,
      recordedAt: new Date('2026-10-10T12:00:01Z'),
      kind: 'tool_called',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      stepKey: null,
      parent: null,
      contentSource: null,
      decision: null,
      promptCause: null,
      approval: null,
      payload: { callID: 'call-1', runID: 'run-1', tool: 'web.fetch', toolUseID: 'use-1' },
      erasable: { status: 'readable', fields: { input: { url: 'https://example.com/' } } },
    }),
  ).toStrictEqual({
    kind: 'tool_called',
    recordedAt: new Date('2026-10-10T12:00:01Z'),
    sequence: 5,
    thread: 'conversation',
    toolCall: {
      callID: 'call-1',
      input: { url: 'https://example.com/' },
      runID: 'run-1',
      tool: 'web.fetch',
    },
  });
});

test('it carries a tool result with its outcome and content', () => {
  expect(
    toContractRecord({
      sequence: 6,
      recordedAt: new Date('2026-10-10T12:00:02Z'),
      kind: 'tool_result',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      stepKey: null,
      parent: 5,
      contentSource: 'untrusted',
      decision: null,
      promptCause: null,
      approval: null,
      payload: { callID: 'call-1', outcome: 'result', actionID: null, sources: {} },
      erasable: { status: 'readable', fields: { result: { status: 200, text: 'Example Domain' } } },
    }),
  ).toStrictEqual({
    kind: 'tool_result',
    recordedAt: new Date('2026-10-10T12:00:02Z'),
    sequence: 6,
    thread: 'conversation',
    toolCall: {
      callID: 'call-1',
      content: { result: { status: 200, text: 'Example Domain' } },
      outcome: 'result',
    },
  });
});

test('it shows a failed tool result as cancelled when its action is among the cancelled ones', () => {
  const record = buildMockLogRecord({
    kind: 'tool_result',
    thread: 'conversation',
    payload: { callID: 'call-1', outcome: 'failed', actionID: 'action-1', sources: {} },
    erasable: { status: 'shredded' },
  });

  const lookups = {
    actions: new Map(),
    cancelledActionIDs: new Set(['action-1']),
    definitionNotices: new Map(),
    placeNarrowings: new Map(),
    proposals: new Map(),
    removedSequences: new Set<number>(),
    expiredSequences: new Set<number>(),
    stopCancelledActions: new Map(),
    reminders: new Map(),
    taskDirectory: [],
    voidedReplies: new Map(),
  };

  expect(toContractRecord(record, lookups)?.toolCall).toStrictEqual({
    callID: 'call-1',
    outcome: 'cancelled',
  });
});

test('it keeps a forgotten tool result with its outcome and no content', () => {
  expect(
    toContractRecord({
      sequence: 6,
      recordedAt: new Date('2026-10-10T12:00:02Z'),
      kind: 'tool_result',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      stepKey: null,
      parent: 5,
      contentSource: 'untrusted',
      decision: null,
      promptCause: null,
      approval: null,
      payload: { callID: 'call-1', outcome: 'result', actionID: null, sources: {} },
      erasable: { status: 'shredded' },
    }),
  ).toStrictEqual({
    kind: 'tool_result',
    recordedAt: new Date('2026-10-10T12:00:02Z'),
    sequence: 6,
    thread: 'conversation',
    toolCall: { callID: 'call-1', outcome: 'result' },
  });
});

test('it shows no record that belongs to no thread', () => {
  const record = buildMockLogRecord({
    kind: 'session.enrolled',
    thread: null,
    payload: { identityID: 's-1' },
    erasable: { status: 'readable', fields: { label: 'laptop' } },
  });

  expect(toContractRecord(record)).toBeNull();
});

test('it carries the context a turn end recorded for its last model call', () => {
  const record = buildMockLogRecord({
    sequence: 21,
    recordedAt: new Date('2026-10-10T12:00:05Z'),
    kind: 'model.turn_ended',
    thread: 'conversation',
    payload: {
      model: 'claude-test-1',
      profile: 'chat-direct',
      inputTokens: 500,
      contextSize: 41_000,
      contextWindow: 400_000,
    },
  });

  expect(toContractRecord(record)).toStrictEqual({
    context: { size: 41_000, window: 400_000 },
    kind: 'model.turn_ended',
    recordedAt: new Date('2026-10-10T12:00:05Z'),
    sequence: 21,
    thread: 'conversation',
  });
});

test('it marks a turn end that ended silently', () => {
  const record = buildMockLogRecord({
    sequence: 22,
    recordedAt: new Date('2026-10-10T12:00:06Z'),
    kind: 'model.turn_ended',
    thread: 'conversation',
    payload: { model: 'claude-test-1', profile: 'chat-direct', inputTokens: 500, isSilent: true },
  });

  expect(toContractRecord(record)).toStrictEqual({
    isSilentTurn: true,
    kind: 'model.turn_ended',
    recordedAt: new Date('2026-10-10T12:00:06Z'),
    sequence: 22,
    thread: 'conversation',
  });
});

test('it carries no context on a turn end recorded before the context was', () => {
  const record = buildMockLogRecord({
    sequence: 21,
    recordedAt: new Date('2026-10-10T12:00:05Z'),
    kind: 'model.turn_ended',
    thread: 'conversation',
    payload: { model: 'claude-test-1', profile: 'chat-direct', inputTokens: 500 },
  });

  expect(toContractRecord(record)).toStrictEqual({
    kind: 'model.turn_ended',
    recordedAt: new Date('2026-10-10T12:00:05Z'),
    sequence: 21,
    thread: 'conversation',
  });
});

test('it carries a compaction with its trigger and its token counts before and after', () => {
  const record = buildMockLogRecord({
    sequence: 20,
    recordedAt: new Date('2026-10-10T12:00:04Z'),
    kind: 'model.compacted',
    thread: 'conversation',
    payload: {
      model: 'claude-test-1',
      profile: 'chat-direct',
      trigger: 'auto',
      preTokens: 384_000,
      postTokens: 42_000,
    },
  });

  expect(toContractRecord(record)).toStrictEqual({
    compaction: { postTokens: 42_000, preTokens: 384_000, trigger: 'auto' },
    kind: 'model.compacted',
    recordedAt: new Date('2026-10-10T12:00:04Z'),
    sequence: 20,
    thread: 'conversation',
  });
});

test('it carries a compaction whose session reported no after count without one', () => {
  const record = buildMockLogRecord({
    sequence: 20,
    recordedAt: new Date('2026-10-10T12:00:04Z'),
    kind: 'model.compacted',
    thread: 'conversation',
    payload: { trigger: 'manual', preTokens: 384_000, postTokens: null },
  });

  expect(toContractRecord(record)?.compaction).toStrictEqual({
    preTokens: 384_000,
    trigger: 'manual',
  });
});

test('it carries a summary with its trigger, its sizes and its text', () => {
  const record = buildMockLogRecord({
    sequence: 21,
    recordedAt: new Date('2026-10-10T12:00:05Z'),
    kind: 'model.session_summarized',
    thread: 'conversation',
    payload: {
      model: 'claude-test-1',
      profile: 'chat-direct',
      throughSequence: 20,
      trigger: 'threshold',
      contextSize: 165_000,
      summaryTokens: 1200,
      isCut: false,
    },
    erasable: { status: 'readable', fields: { text: 'Open threads: the gauge report.' } },
  });

  expect(toContractRecord(record)).toStrictEqual({
    kind: 'model.session_summarized',
    recordedAt: new Date('2026-10-10T12:00:05Z'),
    sequence: 21,
    summary: {
      contextSize: 165_000,
      summaryTokens: 1200,
      text: 'Open threads: the gauge report.',
      trigger: 'threshold',
    },
    thread: 'conversation',
  });
});

test('it carries a summary a forget erased with no text', () => {
  const record = buildMockLogRecord({
    kind: 'model.session_summarized',
    thread: 'conversation',
    payload: { trigger: 'overflow', summaryTokens: 1200 },
    erasable: { status: 'shredded' },
  });

  expect(toContractRecord(record)?.summary).toStrictEqual({
    summaryTokens: 1200,
    trigger: 'overflow',
  });
});

test('it carries the reason of a session that a turn rebuilt from the log', () => {
  const record = buildMockLogRecord({
    kind: 'model.session_opened',
    thread: 'conversation',
    payload: {
      kind: 'rebuild',
      reason: 'lost',
      lostSessionID: null,
      summarySequence: null,
      recentRecords: 0,
      recentEvents: 0,
      recalledThrough: 0,
      status: {},
      personaHash: 'sha256:persona',
      policyHash: 'sha256:policy',
    },
  });

  expect(toContractRecord(record)?.rebuild).toStrictEqual({ reason: 'lost' });
});

test('it carries a rebuild with no reason for a session that the picker replaced without one', () => {
  const record = buildMockLogRecord({
    kind: 'model.session_opened',
    thread: 'conversation',
    payload: {
      kind: 'rebuild',
      reason: null,
      lostSessionID: null,
      summarySequence: null,
      recentRecords: 0,
      recentEvents: 0,
      recalledThrough: 0,
      status: {},
      personaHash: 'sha256:persona',
      policyHash: 'sha256:policy',
    },
  });

  expect(toContractRecord(record)?.rebuild).toStrictEqual({ reason: null });
});

test('it carries the failures in a row of a failed compaction, and never its error', () => {
  const record = buildMockLogRecord({
    sequence: 22,
    recordedAt: new Date('2026-10-10T12:00:06Z'),
    kind: 'model.compaction_failed',
    thread: 'conversation',
    payload: { trigger: 'threshold', failures: 2 },
    erasable: { status: 'readable', fields: { message: 'the summary call failed' } },
  });

  expect(toContractRecord(record)).toStrictEqual({
    compactionFailure: { failures: 2 },
    kind: 'model.compaction_failed',
    recordedAt: new Date('2026-10-10T12:00:06Z'),
    sequence: 22,
    thread: 'conversation',
  });
});

test('it carries the versions a recall delivered with their scores, and no text', () => {
  const record = buildMockLogRecord({
    sequence: 11,
    recordedAt: new Date('2026-10-10T12:00:02Z'),
    kind: 'memory.recalled',
    thread: 'conversation',
    payload: {
      items: [
        { itemID: 'item-a', version: 2, score: 0.61 },
        { itemID: 'item-b', version: 1 },
      ],
    },
    erasable: { status: 'none' },
  });

  expect(toContractRecord(record)).toStrictEqual({
    kind: 'memory.recalled',
    recall: {
      items: [
        { itemID: 'item-a', version: 2, score: 0.61 },
        { itemID: 'item-b', version: 1 },
      ],
    },
    recordedAt: new Date('2026-10-10T12:00:02Z'),
    sequence: 11,
    thread: 'conversation',
  });
});

test('it carries no versions for a recall whose items do not fit its codec', () => {
  const record = buildMockLogRecord({
    sequence: 11,
    recordedAt: new Date('2026-10-10T12:00:02Z'),
    kind: 'memory.recalled',
    thread: 'conversation',
    payload: { items: [{ itemID: 'item-a', version: 2 }, { itemID: 'item-c' }] },
    erasable: { status: 'none' },
  });

  expect(toContractRecord(record)?.recall).toStrictEqual({ items: [] });
});

test('it carries a kept moment with its IDs and its title', () => {
  const record = buildMockLogRecord({
    sequence: 15,
    recordedAt: new Date('2026-10-10T12:00:06Z'),
    kind: 'moment_kept',
    thread: 'conversation',
    payload: {
      momentID: '5d1c9e2a-7b3f-4a6d-8c0e-1f2a3b4c5d6e',
      shortID: 'q4n8v2hw6t',
      thread: 'conversation',
      firstSequence: 3,
      lastSequence: 9,
      keptBy: 'model',
      keptThread: 'conversation',
      model: 'claude-test-4',
    },
    erasable: { status: 'readable', fields: { title: 'The ladder on the stairs' } },
  });

  expect(toContractRecord(record)).toStrictEqual({
    kind: 'moment_kept',
    moment: {
      momentID: '5d1c9e2a-7b3f-4a6d-8c0e-1f2a3b4c5d6e',
      shortID: 'q4n8v2hw6t',
      title: 'The ladder on the stairs',
    },
    recordedAt: new Date('2026-10-10T12:00:06Z'),
    sequence: 15,
    thread: 'conversation',
  });
});

test('it carries a skill that a rule applied as a notice with its name, its version and the rule', () => {
  const record = buildMockLogRecord({
    sequence: 21,
    recordedAt: new Date('2026-10-10T12:00:06Z'),
    kind: 'skills.write_applied',
    thread: 'conversation',
    payload: {
      writeID: 'k7m2p9x4w1',
      approvalID: '2b7e4c1a-9d3f-4e8a-b6c5-0f1e2d3c4b5a',
      name: 'kite-forecast',
      skillHash: 'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90',
      baseHash: null,
      rule: { id: 'allow-skill-writes', revision: 2 },
      provenance: { runID: 'run-1', callID: 'call-1', profile: 'standard' },
    },
  });

  expect(toContractRecord(record)).toStrictEqual({
    kind: 'skills.write_applied',
    recordedAt: new Date('2026-10-10T12:00:06Z'),
    sequence: 21,
    skillNotice: {
      name: 'kite-forecast',
      skillHash: 'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90',
      isNew: true,
      ruleID: 'allow-skill-writes',
    },
    thread: 'conversation',
  });
});

test('it carries a destroyed moment with its IDs and no title', () => {
  const record = buildMockLogRecord({
    sequence: 15,
    recordedAt: new Date('2026-10-10T12:00:06Z'),
    kind: 'moment_kept',
    thread: 'conversation',
    payload: {
      momentID: '5d1c9e2a-7b3f-4a6d-8c0e-1f2a3b4c5d6e',
      shortID: 'q4n8v2hw6t',
      thread: 'conversation',
      firstSequence: 3,
      lastSequence: 9,
      keptBy: 'model',
      keptThread: 'conversation',
      model: 'claude-test-4',
    },
    erasable: { status: 'shredded' },
  });

  expect(toContractRecord(record)?.moment).toStrictEqual({
    momentID: '5d1c9e2a-7b3f-4a6d-8c0e-1f2a3b4c5d6e',
    shortID: 'q4n8v2hw6t',
  });
});

test('it carries a task message with its sender named from the directory', () => {
  const record = buildMockLogRecord({
    sequence: 16,
    recordedAt: new Date('2026-10-10T12:00:07Z'),
    kind: 'task_message',
    thread: 'conversation',
    payload: {
      messageID: 'm7q2x9k4pa',
      from: 'k3x9m2p7qa',
      to: 'conversation',
      kind: 'question',
      replyTo: null,
      onBehalfOf: [],
      hop: 2,
      hopLimit: 20,
      wake: true,
      woke: true,
      opensWait: true,
      source: 'task:k3x9m2p7qa',
    },
    erasable: { status: 'readable', fields: { body: 'Which bed gets the beans?' } },
  });

  const lookups = {
    actions: new Map(),
    cancelledActionIDs: new Set<string>(),
    definitionNotices: new Map(),
    placeNarrowings: new Map(),
    proposals: new Map(),
    removedSequences: new Set<number>(),
    expiredSequences: new Set<number>(),
    stopCancelledActions: new Map(),
    reminders: new Map(),
    taskDirectory: [
      {
        taskID: 'k3x9m2p7qa',
        name: 'Garden plan',
        brief: 'Plan the beds.',
        wakeable: true,
        speaker: 'plain_task' as const,
      },
    ],
    voidedReplies: new Map(),
  };

  expect(toContractRecord(record, lookups)?.taskMessage).toStrictEqual({
    from: 'k3x9m2p7qa',
    fromName: 'Garden plan',
    hop: 2,
    kind: 'question',
    messageID: 'm7q2x9k4pa',
    text: 'Which bed gets the beans?',
    to: 'conversation',
    woke: true,
  });
});

test('it carries a forgotten task reply with the message it answers and no text', () => {
  const record = buildMockLogRecord({
    sequence: 17,
    recordedAt: new Date('2026-10-10T12:00:08Z'),
    kind: 'task_message',
    thread: 'k3x9m2p7qa',
    payload: {
      messageID: 'p2w8r5t1ka',
      from: 'conversation',
      to: 'k3x9m2p7qa',
      kind: 'reply',
      replyTo: 'm7q2x9k4pa',
      onBehalfOf: [],
      hop: 3,
      hopLimit: 20,
      wake: true,
      woke: false,
      opensWait: false,
      source: 'task:conversation',
    },
    erasable: { status: 'shredded' },
  });

  expect(toContractRecord(record)?.taskMessage).toStrictEqual({
    from: 'conversation',
    fromName: 'conversation',
    hop: 3,
    kind: 'reply',
    messageID: 'p2w8r5t1ka',
    replyTo: 'm7q2x9k4pa',
    to: 'k3x9m2p7qa',
    woke: false,
  });
});

test('it renders an exchange notice that names both tasks and links to the receiver', () => {
  const record = buildMockLogRecord({
    sequence: 18,
    recordedAt: new Date('2026-10-10T12:00:09Z'),
    kind: 'task.exchange_limited',
    thread: 'k3x9m2p7qa',
    payload: {
      messageID: 'm7q2x9k4pa',
      stepKey: 'k3x9m2p7qa:4',
      from: 'k3x9m2p7qa',
      to: 'w5n1c8d3ra',
      hops: 21,
      waiting: { taskID: 'w5n1c8d3ra', onTaskID: 'k3x9m2p7qa' },
    },
  });

  const lookups = {
    actions: new Map(),
    cancelledActionIDs: new Set<string>(),
    definitionNotices: new Map(),
    placeNarrowings: new Map(),
    proposals: new Map(),
    removedSequences: new Set<number>(),
    expiredSequences: new Set<number>(),
    stopCancelledActions: new Map(),
    reminders: new Map(),
    taskDirectory: [
      {
        taskID: 'k3x9m2p7qa',
        name: 'Garden plan',
        brief: 'Plan the beds.',
        wakeable: true,
        speaker: 'plain_task' as const,
      },
      {
        taskID: 'w5n1c8d3ra',
        name: 'Seed order',
        brief: 'Order seeds.',
        wakeable: true,
        speaker: 'plain_task' as const,
      },
    ],
    voidedReplies: new Map(),
  };

  expect(toContractRecord(record, lookups)?.exchangeNotice).toStrictEqual({
    link: { label: 'Open the exchange', messageID: 'm7q2x9k4pa', taskID: 'w5n1c8d3ra' },
    text: 'Garden plan and Seed order exchanged 21 messages with no outside cause. New messages between them wait for the next one. Seed order is waiting on Garden plan.',
  });
});

test('it lists the actions a stop cancelled on its record', () => {
  const record = buildMockLogRecord({
    sequence: 19,
    recordedAt: new Date('2026-10-10T12:00:10Z'),
    kind: 'task.stopped',
    thread: 'conversation',
    payload: { taskID: 'conversation', stepKey: null, timerIDs: [], resumeState: 'waiting' },
  });

  const lookups = {
    actions: new Map(),
    cancelledActionIDs: new Set<string>(),
    definitionNotices: new Map(),
    placeNarrowings: new Map(),
    proposals: new Map(),
    removedSequences: new Set<number>(),
    expiredSequences: new Set<number>(),
    stopCancelledActions: new Map([
      [19, [{ actionID: '5d7f9b1c-3e2a-4c6d-8f0b-1a3c5e7d9f24', tool: 'test.send' }]],
    ]),
    reminders: new Map(),
    taskDirectory: [],
    voidedReplies: new Map(),
  };

  expect(toContractRecord(record, lookups)?.stop).toStrictEqual({
    cancelledActions: [{ actionID: '5d7f9b1c-3e2a-4c6d-8f0b-1a3c5e7d9f24', tool: 'test.send' }],
  });
});

test('it marks a shredded record that a forget named as removed', () => {
  const record = buildMockLogRecord({
    sequence: 12,
    kind: 'owner_message',
    thread: 'conversation',
    erasable: { status: 'shredded' },
  });

  const lookups = {
    actions: new Map(),
    cancelledActionIDs: new Set<string>(),
    definitionNotices: new Map(),
    placeNarrowings: new Map(),
    proposals: new Map(),
    removedSequences: new Set([12]),
    expiredSequences: new Set<number>(),
    stopCancelledActions: new Map(),
    reminders: new Map(),
    taskDirectory: [],
    voidedReplies: new Map(),
  };

  expect(toContractRecord(record, lookups)?.isRemoved).toBeTrue();
});

test.each([
  ['unreadable' as const, new Set([12])],
  ['shredded' as const, new Set<number>()],
])('it leaves a %s record that no forget named unmarked', (status, removedSequences) => {
  const record = buildMockLogRecord({
    sequence: 12,
    kind: 'owner_message',
    thread: 'conversation',
    erasable: { status },
  });

  const lookups = {
    actions: new Map(),
    cancelledActionIDs: new Set<string>(),
    definitionNotices: new Map(),
    placeNarrowings: new Map(),
    proposals: new Map(),
    removedSequences,
    expiredSequences: new Set<number>(),
    stopCancelledActions: new Map(),
    reminders: new Map(),
    taskDirectory: [],
    voidedReplies: new Map(),
  };

  expect(toContractRecord(record, lookups)).not.toHaveProperty('isRemoved');
});

test.each([
  ['an expiry named', new Set([12]), new Set<number>(), { isExpired: true }],
  ['a forget named', new Set<number>(), new Set([12]), { isRemoved: true }],
  ['both named', new Set([12]), new Set([12]), { isRemoved: true }],
])('it marks a shredded record that %s', (_name, expiredSequences, removedSequences, marked) => {
  const record = buildMockLogRecord({
    sequence: 12,
    kind: 'tool_result',
    thread: 'conversation',
    erasable: { status: 'shredded' },
  });

  const lookups = {
    actions: new Map(),
    cancelledActionIDs: new Set<string>(),
    definitionNotices: new Map(),
    placeNarrowings: new Map(),
    proposals: new Map(),
    removedSequences,
    expiredSequences,
    stopCancelledActions: new Map(),
    reminders: new Map(),
    taskDirectory: [],
    voidedReplies: new Map(),
  };

  expect(toContractRecord(record, lookups)).toMatchObject(marked);
});

test('it carries the proposal that a record created', () => {
  const ctx = setupTest();

  const record = buildMockLogRecord({
    sequence: 12,
    recordedAt: new Date('2026-10-10T12:00:02Z'),
    kind: 'policy.action_proposed',
    thread: 'conversation',
    payload: {},
  });

  const proposals = new Map([[12, { proposalID: 'a1b2c3d4', shortID: 'xk3p9q2w7a' }]]);

  expect(toContractRecord(record, { ...ctx.noLookups, proposals })).toStrictEqual({
    kind: 'policy.action_proposed',
    proposal: { proposalID: 'a1b2c3d4', shortID: 'xk3p9q2w7a' },
    recordedAt: new Date('2026-10-10T12:00:02Z'),
    sequence: 12,
    thread: 'conversation',
  });
});

test('it leaves the proposal off a record that created none', () => {
  const record = buildMockLogRecord({
    sequence: 13,
    recordedAt: new Date('2026-10-10T12:00:03Z'),
    kind: 'policy.action_proposed',
    thread: 'conversation',
    payload: {},
  });

  expect(toContractRecord(record)).toStrictEqual({
    kind: 'policy.action_proposed',
    recordedAt: new Date('2026-10-10T12:00:03Z'),
    sequence: 13,
    thread: 'conversation',
  });
});

test.each([
  {
    label: 'a finished removal names the record',
    status: 'done',
    tool: 'forget.message',
    callSequence: 3,
    erasable: { status: 'readable', fields: { result: { removed: '4190', kind: 'tool_result' } } },
    removal: { kind: 'tool_result', sequence: 4190, callSequence: 3 },
  },
  {
    label: 'a finished removal that no call made names no call',
    status: 'done',
    tool: 'forget.message',
    callSequence: null,
    erasable: { status: 'readable', fields: { result: { removed: '4190', kind: 'tool_result' } } },
    removal: { kind: 'tool_result', sequence: 4190 },
  },
  {
    label: 'a failed removal names nothing',
    status: 'failed',
    tool: 'forget.message',
    callSequence: 3,
    erasable: { status: 'readable', fields: { message: 'nixie cannot remove a session record' } },
    removal: undefined,
  },
  {
    label: 'the outcome of another tool names nothing',
    status: 'done',
    tool: 'mail.send',
    callSequence: 3,
    erasable: { status: 'readable', fields: { result: { removed: '4190', kind: 'tool_result' } } },
    removal: undefined,
  },
  {
    label: 'an outcome with its result erased names nothing',
    status: 'done',
    tool: 'forget.message',
    callSequence: 3,
    erasable: { status: 'shredded' },
    removal: undefined,
  },
] as const)('it $label', (row) => {
  const ctx = setupTest();

  const record = buildMockLogRecord({
    sequence: 12,
    recordedAt: new Date('2026-10-10T12:00:00Z'),
    kind: 'action.outcome',
    thread: 'conversation',
    payload: { actionID: 'action-1', status: row.status, attempt: 1, reason: null },
    erasable: row.erasable,
  });

  const lookups = {
    ...ctx.noLookups,
    actions: new Map([['action-1', { tool: row.tool, callSequence: row.callSequence }]]),
  };

  expect(toContractRecord(record, lookups)?.removal).toStrictEqual(row.removal);
});

test.each([
  [false, '2027-03-09T03:00:00.000Z', null],
  [true, '2027-03-09T05:05:00.000Z', 7500],
])(
  'it carries a reminder for a fire on the conversation thread (catch-up: %p)',
  (isCatchUp, firedAt, lateBySeconds) => {
    const ctx = setupTest();

    const record = buildMockLogRecord({
      sequence: 40,
      recordedAt: new Date(firedAt),
      kind: 'trigger.fired',
      thread: 'conversation',
      payload: {
        definitionID: 'call-the-dentist',
        definitionHash: 'hash-1',
        source: 'at',
        dedupeKey: 'key-1',
        kind: 'at',
        scheduledFor: '2027-03-09T03:00:00.000Z',
        firedAt,
        isCatchUp,
        skipped: [],
        skippedCount: 0,
      },
    });

    const result = toContractRecord(record, {
      ...ctx.noLookups,
      reminders: new Map([[40, { name: 'Dentist', note: 'Call the dentist about the crown.' }]]),
    });

    expect(result?.reminder).toStrictEqual({
      name: 'Dentist',
      note: 'Call the dentist about the crown.',
      scheduledFor: '2027-03-09T03:00:00.000Z',
      lateBySeconds,
    });
  },
);

test.each([
  ['a fire on the thread of a task', 'water-the-tomatoes', 'schedule'],
  ['a poll fire', 'conversation', 'poll'],
])('it carries no reminder for %s', (_name, thread, kind) => {
  const ctx = setupTest();

  const record = buildMockLogRecord({
    sequence: 41,
    recordedAt: new Date('2027-03-09T03:00:00Z'),
    kind: 'trigger.fired',
    thread,
    payload: {
      definitionID: 'call-the-dentist',
      definitionHash: 'hash-1',
      source: 'at',
      dedupeKey: 'key-1',
      kind,
      scheduledFor: '2027-03-09T03:00:00.000Z',
      firedAt: '2027-03-09T03:00:00.000Z',
      isCatchUp: false,
      skipped: [],
      skippedCount: 0,
    },
  });

  const result = toContractRecord(record, {
    ...ctx.noLookups,
    reminders: new Map([[41, { name: 'Dentist', note: 'Call the dentist.' }]]),
  });

  expect(result?.reminder).toBeUndefined();
});

test('it carries the notice that the lookup holds for a definition change', () => {
  const ctx = setupTest();

  const record = buildMockLogRecord({
    sequence: 12,
    kind: 'definition.changed',
    thread: 'conversation',
  });

  const notice = {
    definitionID: 'water-the-tomatoes',
    name: 'Water the tomatoes',
    operation: 'add',
    shortID: 'k3x9m2p7qa',
    changeID: '0b9d8f0e-6f1c-4d2a-9b7e-3c5a1d2e4f60',
    hasVersion: true,
    rendered: 'every Friday at 08:00',
    next: 'Fri 12 Mar',
    state: 'in_force',
    isUnreadable: false,
  } as const;

  const lookups: RecordLookups = {
    ...ctx.noLookups,
    definitionNotices: new Map([[12, notice]]),
  };

  expect(toContractRecord(record, lookups)?.definitionNotice).toStrictEqual(notice);
});

test('it carries no notice for a definition change that the lookup does not hold', () => {
  const ctx = setupTest();

  const record = buildMockLogRecord({
    sequence: 12,
    kind: 'definition.changed',
    thread: 'conversation',
  });

  expect(toContractRecord(record, ctx.noLookups)).not.toHaveProperty('definitionNotice');
});

test('it marks a model reply that a void names as voided with the reason', () => {
  const record = buildMockLogRecord({
    sequence: 9,
    recordedAt: new Date('2026-10-10T12:00:01Z'),
    kind: 'model.reply',
    thread: 'conversation',
    payload: { model: 'claude-test-1', profile: 'chat-direct' },
    erasable: { status: 'readable', fields: { text: 'Hello.' } },
  });

  const lookups = {
    actions: new Map(),
    cancelledActionIDs: new Set<string>(),
    definitionNotices: new Map(),
    placeNarrowings: new Map(),
    proposals: new Map(),
    removedSequences: new Set<number>(),
    expiredSequences: new Set<number>(),
    stopCancelledActions: new Map(),
    reminders: new Map(),
    taskDirectory: [],
    voidedReplies: new Map([[9, 'attempt_failed' as const]]),
  };

  expect(toContractRecord(record, lookups)?.message).toStrictEqual({
    isVoided: true,
    text: 'Hello.',
    voidReason: 'attempt_failed',
  });
});

test('it names the reply and the reason on a void record', () => {
  const record = buildMockLogRecord({
    sequence: 12,
    recordedAt: new Date('2026-10-10T12:00:05Z'),
    kind: 'model.reply_voided',
    thread: 'conversation',
    payload: { replySequence: 9, runID: 'run-1', reason: 'attempt_lost' },
  });

  expect(toContractRecord(record)).toStrictEqual({
    kind: 'model.reply_voided',
    recordedAt: new Date('2026-10-10T12:00:05Z'),
    sequence: 12,
    thread: 'conversation',
    voidedReply: { sequence: 9, reason: 'attempt_lost' },
  });
});

test.each([
  {
    title: 'a lowered place with its level',
    payload: { shortID: 'abc', callID: 'call-1', trust: 'read' },
    expected: { place: 'tickets.example.com', trust: 'read', isRemoved: false },
  },
  {
    title: 'a removed place with no level',
    payload: { shortID: 'abc', callID: 'call-1' },
    expected: { place: 'tickets.example.com', isRemoved: true },
  },
])('it carries the notice of a narrowed place: $title', (row) => {
  const ctx = setupTest();

  const record = buildMockLogRecord({
    sequence: 13,
    recordedAt: new Date('2026-10-10T12:00:00Z'),
    kind: 'places.narrowed',
    thread: 'conversation',
    payload: row.payload,
  });

  const lookups = { ...ctx.noLookups, placeNarrowings: new Map([[13, 'tickets.example.com']]) };

  expect(toContractRecord(record, lookups)).toStrictEqual({
    kind: 'places.narrowed',
    placeNarrowed: row.expected,
    recordedAt: new Date('2026-10-10T12:00:00Z'),
    sequence: 13,
    thread: 'conversation',
  });
});
