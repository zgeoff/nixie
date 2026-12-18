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
      attachments: 0,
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
      attachments: 0,
      content: { kind: 'present', payload: { fields: { text: 'Yes, since noon.' }, payload: {} } },
    },
    {
      eventID: 'e-3',
      v1Sequence: 3,
      atMs: 300,
      actorID: 'owner-1',
      v1Kind: 'owner_message',
      thread: 'conversation',
      attachments: 0,
      content: { kind: 'erased', erasedAtMs: 350, keyGone: 'forgotten' },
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
        sender: null,
        content: { kind: 'present', text: 'Is the shed locked?' },
        copiedFrom: ['e-1'],
      },
      {
        messageID: 'e-2',
        atMs: 200,
        actorID: 'assistant-1',
        sender: null,
        content: { kind: 'present', text: 'Yes, since noon.' },
        copiedFrom: ['e-2'],
      },
      {
        messageID: 'e-3',
        atMs: 300,
        actorID: 'owner-1',
        sender: null,
        content: { kind: 'erased', erasedAtMs: 350, keyGone: 'forgotten' },
        copiedFrom: ['e-3'],
      },
    ],
    damaged: [],
    unseen: [],
    unseenAttachments: 0,
  });
});

test("it links a delivered report to the request and the run end that hold the same words, as the tasks sender's message", () => {
  const plan = collectConversationPlan([
    {
      eventID: 'e-request',
      v1Sequence: 1,
      atMs: 100,
      actorID: 'system/history',
      v1Kind: 'task.run_report_requested',
      thread: 'task-tides',
      attachments: 0,
      content: { kind: 'present', payload: { fields: {}, payload: { reportID: 'r7k2' } } },
    },
    {
      eventID: 'e-ended',
      v1Sequence: 2,
      atMs: 110,
      actorID: 'system/history',
      v1Kind: 'task.run_ended',
      thread: 'task-tides',
      attachments: 0,
      content: { kind: 'present', payload: { fields: {}, payload: { reportID: 'r7k2' } } },
    },
    {
      eventID: 'e-other-ended',
      v1Sequence: 3,
      atMs: 115,
      actorID: 'system/history',
      v1Kind: 'task.run_ended',
      thread: 'task-moon',
      attachments: 0,
      content: { kind: 'present', payload: { fields: {}, payload: { reportID: 'q1x9' } } },
    },
    {
      eventID: 'e-report',
      v1Sequence: 4,
      atMs: 120,
      actorID: 'system/history',
      v1Kind: 'task_message',
      thread: 'conversation',
      attachments: 0,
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
      sender: 'tasks',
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
      attachments: 0,
      content: { kind: 'present', payload: null },
    },
    {
      eventID: 'e-turn',
      v1Sequence: 2,
      atMs: 110,
      actorID: 'owner-1',
      v1Kind: 'owner_message',
      thread: 'conversation',
      attachments: 0,
      content: { kind: 'present', payload: { fields: { text: 'Water the ferns.' }, payload: {} } },
    },
    {
      eventID: 'e-summary',
      v1Sequence: 3,
      atMs: 120,
      actorID: 'assistant-1',
      v1Kind: 'model.session_summarized',
      thread: 'conversation',
      attachments: 0,
      content: { kind: 'present', payload: null },
    },
    {
      eventID: 'e-tool',
      v1Sequence: 4,
      atMs: 125,
      actorID: 'assistant-1',
      v1Kind: 'tool_result',
      thread: 'conversation',
      attachments: 0,
      content: { kind: 'present', payload: null },
    },
    {
      eventID: 'e-elsewhere',
      v1Sequence: 5,
      atMs: 130,
      actorID: 'assistant-1',
      v1Kind: 'model.message',
      thread: 'task-tides',
      attachments: 0,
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
      attachments: 0,
      content: { kind: 'present', payload: { fields: { text: 'Done.' }, payload: {} } },
    },
  ]);

  expect(plan).toStrictEqual({
    contextID: null,
    sessionEventIDs: [],
    messages: [],
    damaged: [],
    unseen: [],
    unseenAttachments: 0,
  });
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
      attachments: 0,
      content: { kind: 'present', payload: { fields: { text: 'When is bin day?' }, payload: {} } },
    },
    {
      eventID: 'e-withdrawn',
      v1Sequence: 11,
      atMs: 110,
      actorID: 'assistant-1',
      v1Kind: 'model.reply',
      thread: 'conversation',
      attachments: 0,
      content: { kind: 'present', payload: { fields: { text: 'Monday, I think.' }, payload: {} } },
    },
    {
      eventID: 'e-void',
      v1Sequence: 12,
      atMs: 120,
      actorID: 'system/history',
      v1Kind: 'model.reply_voided',
      thread: 'conversation',
      attachments: 0,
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
      attachments: 0,
      content: { kind: 'present', payload: { fields: { text: 'Tuesday.' }, payload: {} } },
    },
  ]);

  expect({
    messageIDs: plan.messages.map((message) => message.messageID),
    sessionEventIDs: plan.sessionEventIDs,
  }).toStrictEqual({ messageIDs: ['e-question', 'e-kept'], sessionEventIDs: ['e-withdrawn'] });
});

test.each([
  ['model.reply', { fields: {}, payload: {} }, 'text'],
  ['task_message', { fields: { text: 'wrong field' }, payload: {} }, 'body'],
  ['owner_message', { payload: {} }, 'text'],
])(
  'it names a readable %s whose content %o has no %s as damage, and plans no message for it',
  (v1Kind, payload, field) => {
    const plan = collectConversationPlan([
      {
        eventID: 'e-1',
        v1Sequence: 41,
        atMs: 100,
        actorID: 'owner-1',
        v1Kind,
        thread: 'conversation',
        attachments: 0,
        content: { kind: 'present', payload },
      },
    ]);

    expect({ damaged: plan.damaged, messages: plan.messages }).toStrictEqual({
      damaged: [
        `v1 record 41 (${v1Kind}) has no ${field} to import as a message. Restore the v1 data from a backup taken by v1, and import again.`,
      ],
      messages: [],
    });
  },
);

test('it names no damage for a reply with no text that a void took back, since it plans no message from it', () => {
  const plan = collectConversationPlan([
    {
      eventID: 'e-reply',
      v1Sequence: 7,
      atMs: 100,
      actorID: 'assistant-1',
      v1Kind: 'model.reply',
      thread: 'conversation',
      attachments: 0,
      content: { kind: 'present', payload: { fields: {}, payload: {} } },
    },
    {
      eventID: 'e-void',
      v1Sequence: 8,
      atMs: 200,
      actorID: 'system/history',
      v1Kind: 'model.reply_voided',
      thread: 'conversation',
      attachments: 0,
      content: { kind: 'present', payload: { fields: {}, payload: { replySequence: 7 } } },
    },
    {
      eventID: 'e-question',
      v1Sequence: 9,
      atMs: 300,
      actorID: 'owner-1',
      v1Kind: 'owner_message',
      thread: 'conversation',
      attachments: 0,
      content: { kind: 'present', payload: { fields: { text: 'Is the gate shut?' }, payload: {} } },
    },
  ]);

  expect({
    damaged: plan.damaged,
    messageIDs: plan.messages.map((message) => message.messageID),
    sessionEventIDs: plan.sessionEventIDs,
  }).toStrictEqual({ damaged: [], messageIDs: ['e-question'], sessionEventIDs: ['e-reply'] });
});

test('it lists each message whose attachments stay in history as unseen, blank or with words, and counts every attachment', () => {
  const plan = collectConversationPlan([
    {
      eventID: 'e-photo',
      v1Sequence: 12,
      atMs: 100,
      actorID: 'owner-1',
      v1Kind: 'owner_message',
      thread: 'conversation',
      attachments: 1,
      content: { kind: 'present', payload: { fields: { text: '' }, payload: {} } },
    },
    {
      eventID: 'e-caption',
      v1Sequence: 13,
      atMs: 200,
      actorID: 'owner-1',
      v1Kind: 'owner_message',
      thread: 'conversation',
      attachments: 2,
      content: { kind: 'present', payload: { fields: { text: 'The new shelf.' }, payload: {} } },
    },
  ]);

  expect({
    messages: plan.messages.map((message) => message.content),
    unseen: plan.unseen,
    unseenAttachments: plan.unseenAttachments,
  }).toStrictEqual({
    messages: [
      { kind: 'present', text: '' },
      { kind: 'present', text: 'The new shelf.' },
    ],
    unseen: [
      {
        what: 'v1 message 12',
        detail:
          'it has no words, so the conversation shows it blank, and its 1 attachment, such as an image or a recording, stay only in imported history, where no read shows them',
      },
      {
        what: 'v1 message 13',
        detail:
          'the conversation shows only its words, and its 2 attachments, such as an image or a recording, stay only in imported history, where no read shows them',
      },
    ],
    unseenAttachments: 3,
  });
});

test('it keeps the device v1 named on a message', () => {
  const plan = collectConversationPlan([
    {
      eventID: 'e-1',
      v1Sequence: 1,
      atMs: 100,
      actorID: 'owner-1',
      v1Kind: 'owner_message',
      thread: 'conversation',
      attachments: 0,
      content: {
        kind: 'present',
        payload: { fields: { text: 'Is the shed locked?', sessionLabel: 'phone' }, payload: {} },
      },
    },
  ]);

  expect(plan.messages.map((message) => message.content)).toStrictEqual([
    { kind: 'present', text: 'Is the shed locked?', sessionLabel: 'phone' },
  ]);
});
