import type { z } from 'zod';
import type { Message, MessageType } from '../types.ts';

// Holds the type that declared a message, so a runner checks a message against a type it imports.
export const typeKey: unique symbol = Symbol('nixie.message-type');

interface MessageTypeOptions<V> {
  readonly value: z.ZodType<V>;
}

// Declares a kind of message by what it says. Outside words, times, IDs and files are marked on the
// value's fields, as on an operation's output.
export function messageType<V>(options: MessageTypeOptions<V>): MessageType<V> {
  const type: MessageType<V> = {
    value: options.value,
    is: (message: Message): message is Message<V> => message[typeKey] === type,
  };

  return type;
}
