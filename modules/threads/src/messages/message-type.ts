import type { z } from 'zod';
import type { AnyMessageType, Message, MessageType, MessageWords } from '../types.ts';

// Holds the type that declared a message, so a runner checks a message against a type it imports.
export const typeKey: unique symbol = Symbol('nixie.message-type');

interface MessageTypeOptions<V> extends MessageWords<V> {
  readonly value: z.ZodType<V>;
}

// Declares a kind of message by what it says. Outside words, times, IDs and files are marked on the
// value's fields, as on an operation's output.
export function messageType<V>(options: MessageTypeOptions<V>): MessageType<V> {
  const type: MessageType<V> = {
    ...options,
    is: (message: Message): message is Message<V> => message[typeKey] === type,
  };

  return type;
}

// The type that declared a message, or null once its feature is gone.
export function readMessageType(message: Message): AnyMessageType | null {
  return message[typeKey];
}
