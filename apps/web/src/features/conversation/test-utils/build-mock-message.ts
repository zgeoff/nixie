import type { Message } from '../types.ts';

export function buildMockMessage(
  overrides: Partial<Extract<Message, { state: 'present' }>> = {},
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
