export const THREAD_SUBJECT = 'conversation.thread';
export const MEMBERSHIP_SUBJECT = 'conversation.membership';
export const ASSIGNMENT_SUBJECT = 'conversation.assignment';

// Runner threads other than the main one. A public thread ID never starts with it.
export const INBOX_PREFIX = 'conversation-inbox/';
export const ORIGINAL_MEMBERSHIP_ID = 'conversation-original';

export const THREAD_KINDS = {
  opened: 'conversation.thread-opened',
  memberAdded: 'conversation.member-added',
  modelChosen: 'conversation.model-chosen',
  inboxOpened: 'conversation.inbox-opened',
  inboxChanged: 'conversation.inbox-changed',
  published: 'conversation.published',
  delivered: 'conversation.delivered',
  turnLinked: 'conversation.turn-linked',
  waitSet: 'conversation.wait-set',
  waitReleased: 'conversation.wait-released',
} as const;
