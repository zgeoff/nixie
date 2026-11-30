import type { MessageArrival, MessageArrivalEvent } from '../types';

// An arrival of the library's sign-in code, over the fields that a test sets.
export function buildTestMailEvent(
  overrides: Partial<Omit<MessageArrivalEvent, 'payload'>> & {
    payload?: Partial<MessageArrival>;
  } = {},
): MessageArrivalEvent {
  const { payload, ...event } = overrides;

  return {
    kind: 'message',
    mailbox: { kind: 'own', key: 'mail' },
    dedupeKey: 'host-1',
    occurredAt: '2027-03-09T00:00:00.000Z',
    ...event,
    payload: {
      messageID: 'mz4k8q2w7p',
      threadID: 'th6p2k9w4x',
      receivedAt: Date.parse('2027-03-09T00:00:00Z'),
      from: 'hello@library.example.org',
      subject: 'Your sign-in code',
      ...payload,
    },
  };
}
