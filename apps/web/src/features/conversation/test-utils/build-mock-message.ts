import type { Message } from '../types.ts';

// A message as conversation.read answers it: present, from the owner's actor.
export function buildMockMessage(
  overrides: Partial<Extract<Message, { author: { kind: 'actor' } }>> = {},
): Message {
  return {
    messageID: 'msg-1',
    atMs: 1_800_000_000_000,
    author: { kind: 'actor', actorID: 'actor-owner' },
    state: 'present',
    text: 'Hello',
    ...overrides,
  };
}
