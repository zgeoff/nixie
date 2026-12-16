import { expect, test } from 'bun:test';
import { collectConversationPlan } from './collect-conversation-plan.ts';

test('it plans each v1 message on the conversation thread in order, with its text and author', () => {
  const plan = collectConversationPlan([
    {
      eventID: 'e-1',
      seq: 1,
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
      seq: 2,
      atMs: 200,
      actorID: 'assistant-1',
      v1Kind: 'model.reply',
      thread: 'conversation',
      content: { kind: 'present', payload: { fields: { text: 'Yes, since noon.' }, payload: {} } },
    },
    {
      eventID: 'e-3',
      seq: 3,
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
      seq: 1,
      atMs: 100,
      actorID: 'system/history',
      v1Kind: 'task.run_report_requested',
      thread: 'task-tides',
      content: { kind: 'present', payload: { fields: {}, payload: { reportID: 'r7k2' } } },
    },
    {
      eventID: 'e-ended',
      seq: 2,
      atMs: 110,
      actorID: 'system/history',
      v1Kind: 'task.run_ended',
      thread: 'task-tides',
      content: { kind: 'present', payload: { fields: {}, payload: { reportID: 'r7k2' } } },
    },
    {
      eventID: 'e-other-ended',
      seq: 3,
      atMs: 115,
      actorID: 'system/history',
      v1Kind: 'task.run_ended',
      thread: 'task-moon',
      content: { kind: 'present', payload: { fields: {}, payload: { reportID: 'q1x9' } } },
    },
    {
      eventID: 'e-report',
      seq: 4,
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
      seq: 1,
      atMs: 100,
      actorID: 'assistant-1',
      v1Kind: 'model.transcript_opened',
      thread: 'conversation',
      content: { kind: 'present', payload: null },
    },
    {
      eventID: 'e-turn',
      seq: 2,
      atMs: 110,
      actorID: 'owner-1',
      v1Kind: 'owner_message',
      thread: 'conversation',
      content: { kind: 'present', payload: { fields: { text: 'Water the ferns.' }, payload: {} } },
    },
    {
      eventID: 'e-summary',
      seq: 3,
      atMs: 120,
      actorID: 'assistant-1',
      v1Kind: 'model.session_summarized',
      thread: 'conversation',
      content: { kind: 'present', payload: null },
    },
    {
      eventID: 'e-tool',
      seq: 4,
      atMs: 125,
      actorID: 'assistant-1',
      v1Kind: 'tool_result',
      thread: 'conversation',
      content: { kind: 'present', payload: null },
    },
    {
      eventID: 'e-elsewhere',
      seq: 5,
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
      seq: 1,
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
        seq: 41,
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
