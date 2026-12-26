import { typeKey } from '../messages/type-key.ts';
import type { AnyMessageType, Message } from '../types.ts';

export interface MessageFacts extends Partial<Omit<Message, typeof typeKey>> {
  readonly value: unknown;

  // The type that declared it, or null when its feature has gone.
  readonly declaredBy: AnyMessageType | null;
}

// A message as a step reads it, for a test of its words that runs no thread. It is from a feature
// unless the facts name another sender.
export function buildMessage(facts: MessageFacts): Message {
  const { declaredBy, ...given } = facts;

  return {
    seq: 1,
    id: 'message-1',
    type: 'garden.note',
    atMs: 0,
    wakesAtMs: null,
    from: { kind: 'feature', name: 'garden' },
    ...given,
    [typeKey]: declaredBy,
  };
}
