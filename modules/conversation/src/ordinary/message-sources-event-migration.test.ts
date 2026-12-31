import { expect, test } from 'bun:test';
import { MESSAGE_SOURCES_EVENT_MIGRATION } from './message-sources-event-migration.ts';

test('it gives a message from before nixie kept its source null for both fields', () => {
  const stored = {
    clear: {
      threadID: 'thread-1',
      receiptKey: '5d41',
      isOpening: true,
      author: { kind: 'user' },
      originThreadID: null,
      scheduleID: null,
      replyTo: null,
      turnID: null,
      sourceMessageID: null,
      recipientMembershipIDs: ['membership-1'],
    },
    payload: { text: 'Prune the quince.' },
  };

  expect(MESSAGE_SOURCES_EVENT_MIGRATION.up(stored)).toStrictEqual({
    clear: {
      threadID: 'thread-1',
      receiptKey: '5d41',
      isOpening: true,
      author: { kind: 'user' },
      originThreadID: null,
      scheduleID: null,
      replyTo: null,
      turnID: null,
      sourceMessageID: null,
      recipientMembershipIDs: ['membership-1'],
      sourceInboxID: null,
      sourceActionID: null,
    },
    payload: { text: 'Prune the quince.' },
  });
});

test('it keeps the source that a message names', () => {
  const clear = { threadID: 'thread-1', sourceInboxID: 'inbox-2', sourceActionID: 'action-3' };

  expect(MESSAGE_SOURCES_EVENT_MIGRATION.up({ clear, payload: null })).toStrictEqual({
    clear,
    payload: null,
  });
});
