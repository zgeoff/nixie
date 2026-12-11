import { expect, test } from 'bun:test';
import { buildMockLogRecord } from '../test-utils/build-mock-log-record';
import { mergeRecords } from './merge-records';

test('it drops the input and the content of a tool record that a forget names, and keeps its name and outcome', () => {
  const recordedAt = new Date('2026-11-14T10:00:00Z');

  const result = buildMockLogRecord({
    kind: 'tool_result',
    recordedAt,
    sequence: 7,
    thread: 'conversation',
    toolCall: {
      callID: 'call-1',
      content: { page: 'The locker code is 2291.' },
      input: { url: 'https://lockers.test/' },
      outcome: 'ok',
      tool: 'web.fetch',
    },
  });

  const forget = buildMockLogRecord({
    forget: { sequence: 7 },
    kind: 'record.forget_started',
    sequence: 8,
    thread: 'conversation',
  });

  const merged = mergeRecords([result], [forget]);

  expect(merged.records.at(0)).toStrictEqual({
    isRemoved: true,
    kind: 'tool_result',
    recordedAt,
    sequence: 7,
    thread: 'conversation',
    toolCall: { callID: 'call-1', outcome: 'ok', tool: 'web.fetch' },
  });
});

test('it drops the text of a message that a forget names', () => {
  const message = buildMockLogRecord({
    kind: 'owner_message',
    message: { text: 'The shed code is 4417.' },
    sequence: 3,
  });

  const forgotten = buildMockLogRecord({ forget: { sequence: 3 }, kind: 'record.forgotten' });
  const merged = mergeRecords([message], [{ ...forgotten, sequence: 4 }]);

  expect(merged.records.at(0)?.message).toBeUndefined();
  expect(merged.records.at(0)?.isRemoved).toBe(true);
});

test('it lists the client message ID of a forgotten message', () => {
  const message = buildMockLogRecord({
    kind: 'owner_message',
    message: { clientMessageId: '0b9d8f0e-6f1c-4d2a-9b7e-3c5a1d2e4f60', text: 'Hello' },
    sequence: 3,
  });

  const forget = buildMockLogRecord({
    forget: { sequence: 3 },
    kind: 'record.forget_started',
    sequence: 4,
  });

  const merged = mergeRecords([message], [forget]);

  expect(merged.forgottenClientMessageIDs).toStrictEqual(['0b9d8f0e-6f1c-4d2a-9b7e-3c5a1d2e4f60']);
});

test('it leaves a tool record that no forget names readable', () => {
  const result = buildMockLogRecord({
    kind: 'tool_result',
    sequence: 7,
    toolCall: { callID: 'call-1', content: { page: 'The locker code is 2291.' } },
  });

  const merged = mergeRecords([result], []);

  expect(merged.records).toStrictEqual([result]);
});

test('it drops the error text of a failed step record that a forget names', () => {
  const failed = buildMockLogRecord({
    kind: 'task.step_errored',
    sequence: 5,
    task: { error: 'Request failed for private code 6210', stepKey: 'step-1', taskID: 'task-1' },
  });

  const forget = buildMockLogRecord({
    forget: { sequence: 5 },
    kind: 'record.forgotten',
    sequence: 6,
  });

  const record = mergeRecords([failed], [forget]).records.at(0);

  expect(record?.isRemoved).toBe(true);
  expect(record?.task).toStrictEqual({ stepKey: 'step-1', taskID: 'task-1' });
});

test('it marks the reply that a void record names as voided', () => {
  const reply = buildMockLogRecord({
    kind: 'model.reply',
    message: { text: 'Draft.' },
    sequence: 4,
  });

  const other = buildMockLogRecord({
    kind: 'model.reply',
    message: { text: 'Final.' },
    sequence: 6,
  });

  const voidRecord = buildMockLogRecord({
    kind: 'model.reply_voided',
    sequence: 5,
    voidedReply: { sequence: 4, reason: 'attempt_failed' },
  });

  const merged = mergeRecords([reply, voidRecord, other], []);

  expect(merged.records.map((record) => record.message)).toStrictEqual([
    { text: 'Draft.', isVoided: true, voidReason: 'attempt_failed' },
    undefined,
    { text: 'Final.' },
  ]);
});

test('it drops the content of a tool record that an expiry names, and marks it expired, not removed', () => {
  const recordedAt = new Date('2026-11-14T10:00:00Z');

  const result = buildMockLogRecord({
    kind: 'tool_result',
    recordedAt,
    sequence: 7,
    thread: 'conversation',
    toolCall: {
      callID: 'call-1',
      content: { page: 'The locker code is 2291.' },
      outcome: 'ok',
      tool: 'web.fetch',
    },
  });

  const expiry = buildMockLogRecord({
    expiry: { sequences: [7] },
    kind: 'erasure.started',
    sequence: 9,
    thread: 'conversation',
  });

  const merged = mergeRecords([result], [expiry]);

  expect(merged.records.at(0)).toStrictEqual({
    isExpired: true,
    kind: 'tool_result',
    recordedAt,
    sequence: 7,
    thread: 'conversation',
    toolCall: { callID: 'call-1', outcome: 'ok', tool: 'web.fetch' },
  });
});

test('it leaves a kept reply that a void record names as sent', () => {
  const reply = buildMockLogRecord({
    kind: 'model.reply',
    message: { isKept: true, text: 'The seed trays are on the sill.' },
    sequence: 4,
  });

  const voidRecord = buildMockLogRecord({
    kind: 'model.reply_voided',
    sequence: 5,
    voidedReply: { sequence: 4, reason: 'attempt_failed' },
  });

  const merged = mergeRecords([reply, voidRecord], []);

  expect(merged.records.at(0)?.message).toStrictEqual({
    isKept: true,
    text: 'The seed trays are on the sill.',
  });
});

test('it keeps the text of a summary written after a transcript opened later than the last invalidation', () => {
  const invalidated = buildMockLogRecord({ kind: 'model.session_invalidated', sequence: 3 });
  const opened = buildMockLogRecord({ kind: 'model.transcript_opened', sequence: 5 });

  const summary = buildMockLogRecord({
    kind: 'model.session_summarized',
    sequence: 8,
    summary: { summaryTokens: 700, text: 'Open threads: the hose timer.', trigger: 'threshold' },
  });

  const merged = mergeRecords([invalidated, opened, summary], []);

  expect(merged.records.at(-1)?.summary).toStrictEqual({
    summaryTokens: 700,
    text: 'Open threads: the hose timer.',
    trigger: 'threshold',
  });
});

test.each([['task_end' as const], ['transcript' as const]])(
  'it keeps the text of a summary after an invalidation with the scope %s',
  (scope) => {
    const opened = buildMockLogRecord({ kind: 'model.transcript_opened', sequence: 2 });

    const summary = buildMockLogRecord({
      kind: 'model.session_summarized',
      sequence: 4,
      summary: { summaryTokens: 700, text: 'Open threads: the compost bin.', trigger: 'threshold' },
    });

    const invalidated = buildMockLogRecord({
      invalidation: { scope },
      kind: 'model.session_invalidated',
      sequence: 6,
    });

    const merged = mergeRecords([opened, summary, invalidated], []);

    expect(merged.records.at(1)?.summary).toStrictEqual({
      summaryTokens: 700,
      text: 'Open threads: the compost bin.',
      trigger: 'threshold',
    });
  },
);

test('it drops the text of a summary after an invalidation with no scope, past a scoped one', () => {
  const opened = buildMockLogRecord({ kind: 'model.transcript_opened', sequence: 2 });

  const summary = buildMockLogRecord({
    kind: 'model.session_summarized',
    sequence: 4,
    summary: { summaryTokens: 700, text: 'Open threads: the compost bin.', trigger: 'threshold' },
  });

  const forgotten = buildMockLogRecord({ kind: 'model.session_invalidated', sequence: 6 });

  const ended = buildMockLogRecord({
    invalidation: { scope: 'task_end' },
    kind: 'model.session_invalidated',
    sequence: 8,
  });

  const merged = mergeRecords([opened, summary, forgotten, ended], []);

  expect(merged.records.at(1)?.summary).toStrictEqual({ summaryTokens: 700, trigger: 'threshold' });
});
