import { expect, test } from 'bun:test';
import { collectConversationPlan } from './collect-conversation-plan.ts';

test('it plans each v1 message on the conversation thread in order, with its text and author', () => {
  const plan = collectConversationPlan([
    {
      eventID: 'e-1',
      v1Sequence: 1,
      atMs: 100,
      actorID: 'owner-1',
      v1Kind: 'owner_message',
      thread: 'conversation',
      content: {
        kind: 'present',
        payload: { fields: { text: 'Is the shed locked?' }, payload: {} },
      },
    },
    {
      eventID: 'e-2',
      v1Sequence: 2,
      atMs: 200,
      actorID: 'assistant-1',
      v1Kind: 'model.reply',
      thread: 'conversation',
      content: { kind: 'present', payload: { fields: { text: 'Yes, since noon.' }, payload: {} } },
    },
    {
      eventID: 'e-3',
      v1Sequence: 3,
      atMs: 300,
      actorID: 'owner-1',
      v1Kind: 'owner_message',
      thread: 'conversation',
      content: { kind: 'erased', erasedAtMs: 350 },
    },
  ]);

  expect(plan).toStrictEqual({
    contextID: 'conversation',
    sessionEventIDs: [],
    messages: [
      {
        messageID: 'e-1',
        atMs: 100,
        actorID: 'owner-1',
        content: { kind: 'present', text: 'Is the shed locked?' },
        copiedFrom: ['e-1'],
      },
      {
        messageID: 'e-2',
        atMs: 200,
        actorID: 'assistant-1',
        content: { kind: 'present', text: 'Yes, since noon.' },
        copiedFrom: ['e-2'],
      },
      {
        messageID: 'e-3',
        atMs: 300,
        actorID: 'owner-1',
        content: { kind: 'erased', erasedAtMs: 350 },
        copiedFrom: ['e-3'],
      },
    ],
  });
});

test('it links a delivered report to the request and the run end that hold the same words', () => {
  const plan = collectConversationPlan([
    {
      eventID: 'e-request',
      v1Sequence: 1,
      atMs: 100,
      actorID: 'system/history',
      v1Kind: 'task.run_report_requested',
      thread: 'task-tides',
      content: { kind: 'present', payload: { fields: {}, payload: { reportID: 'r7k2' } } },
    },
    {
      eventID: 'e-ended',
      v1Sequence: 2,
      atMs: 110,
      actorID: 'system/history',
      v1Kind: 'task.run_ended',
      thread: 'task-tides',
      content: { kind: 'present', payload: { fields: {}, payload: { reportID: 'r7k2' } } },
    },
    {
      eventID: 'e-other-ended',
      v1Sequence: 3,
      atMs: 115,
      actorID: 'system/history',
      v1Kind: 'task.run_ended',
      thread: 'task-moon',
      content: { kind: 'present', payload: { fields: {}, payload: { reportID: 'q1x9' } } },
    },
    {
      eventID: 'e-report',
      v1Sequence: 4,
      atMs: 120,
      actorID: 'system/history',
      v1Kind: 'task_message',
      thread: 'conversation',
      content: {
        kind: 'present',
        payload: {
          fields: { body: 'High tide is at 06:10.' },
          payload: { kind: 'report', messageID: 'r7k2' },
        },
      },
    },
  ]);

  expect(plan.messages).toStrictEqual([
    {
      messageID: 'e-report',
      atMs: 120,
      actorID: 'system/history',
      content: { kind: 'present', text: 'High tide is at 06:10.' },
      copiedFrom: ['e-report', 'e-request', 'e-ended'],
    },
  ]);
});

test("it puts only the conversation thread's transcripts and summaries in its context", () => {
  const plan = collectConversationPlan([
    {
      eventID: 'e-opened',
      v1Sequence: 1,
      atMs: 100,
      actorID: 'assistant-1',
      v1Kind: 'model.transcript_opened',
      thread: 'conversation',
      content: { kind: 'present', payload: null },
    },
    {
      eventID: 'e-turn',
      v1Sequence: 2,
      atMs: 110,
      actorID: 'owner-1',
      v1Kind: 'owner_message',
      thread: 'conversation',
      content: { kind: 'present', payload: { fields: { text: 'Water the ferns.' }, payload: {} } },
    },
    {
      eventID: 'e-summary',
      v1Sequence: 3,
      atMs: 120,
      actorID: 'assistant-1',
      v1Kind: 'model.session_summarized',
      thread: 'conversation',
      content: { kind: 'present', payload: null },
    },
    {
      eventID: 'e-tool',
      v1Sequence: 4,
      atMs: 125,
      actorID: 'assistant-1',
      v1Kind: 'tool_result',
      thread: 'conversation',
      content: { kind: 'present', payload: null },
    },
    {
      eventID: 'e-elsewhere',
      v1Sequence: 5,
      atMs: 130,
      actorID: 'assistant-1',
      v1Kind: 'model.message',
      thread: 'task-tides',
      content: { kind: 'present', payload: null },
    },
  ]);

  expect(plan.sessionEventIDs).toStrictEqual(['e-opened', 'e-summary']);
});

test('it plans no message and no context for a history with no conversation turn', () => {
  const plan = collectConversationPlan([
    {
      eventID: 'e-elsewhere',
      v1Sequence: 1,
      atMs: 100,
      actorID: 'assistant-1',
      v1Kind: 'model.reply',
      thread: 'task-tides',
      content: { kind: 'present', payload: { fields: { text: 'Done.' }, payload: {} } },
    },
  ]);

  expect(plan).toStrictEqual({ contextID: null, sessionEventIDs: [], messages: [] });
});

test('it throws, naming the record, for a readable message with no text', () => {
  expect(() =>
    collectConversationPlan([
      {
        eventID: 'e-1',
        v1Sequence: 41,
        atMs: 100,
        actorID: 'owner-1',
        v1Kind: 'owner_message',
        thread: 'conversation',
        content: { kind: 'present', payload: { fields: {}, payload: {} } },
      },
    ]),
  ).toThrowWithMessage(
    TypeError,
    'v1 record 41 (owner_message) has no text to import as a message',
  );
});

test('it leaves out a reply that a void took back, and puts its record in the context', () => {
  const plan = collectConversationPlan([
    {
      eventID: 'e-question',
      v1Sequence: 10,
      atMs: 100,
      actorID: 'owner-1',
      v1Kind: 'owner_message',
      thread: 'conversation',
      content: { kind: 'present', payload: { fields: { text: 'When is bin day?' }, payload: {} } },
    },
    {
      eventID: 'e-withdrawn',
      v1Sequence: 11,
      atMs: 110,
      actorID: 'assistant-1',
      v1Kind: 'model.reply',
      thread: 'conversation',
      content: { kind: 'present', payload: { fields: { text: 'Monday, I think.' }, payload: {} } },
    },
    {
      eventID: 'e-void',
      v1Sequence: 12,
      atMs: 120,
      actorID: 'system/history',
      v1Kind: 'model.reply_voided',
      thread: 'conversation',
      content: {
        kind: 'present',
        payload: { payload: { replySequence: 11, runID: 'run-3', reason: 'attempt_failed' } },
      },
    },
    {
      eventID: 'e-kept',
      v1Sequence: 13,
      atMs: 130,
      actorID: 'assistant-1',
      v1Kind: 'model.reply',
      thread: 'conversation',
      content: { kind: 'present', payload: { fields: { text: 'Tuesday.' }, payload: {} } },
    },
  ]);

  expect({
    messageIDs: plan.messages.map((message) => message.messageID),
    sessionEventIDs: plan.sessionEventIDs,
  }).toStrictEqual({ messageIDs: ['e-question', 'e-kept'], sessionEventIDs: ['e-withdrawn'] });
});
