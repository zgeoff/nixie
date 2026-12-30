import type { z } from 'zod';
import type { Message, MessageType, MessageWords } from '../types.ts';
import { typeKey } from './type-key.ts';

interface MessageTypeOptions<V> extends MessageWords<V> {
  readonly value: z.ZodType<V>;
  readonly readValue?: NonNullable<MessageType<V>['readValue']>;
}

// Declares a kind of message by what it says. Outside words, times and IDs are marked on the
// value's fields, as on an operation's output.
export function createMessageType<V>(options: MessageTypeOptions<V>): MessageType<V> {
  const type: MessageType<V> = {
    ...options,
    pickShownAs: options.pickShownAs ?? pickDefaultElement,
    is: (message: Message): message is Message<V> => message[typeKey] === type,
  };

  return type;
}

const DEFAULT_ELEMENT = 'message';

function pickDefaultElement(): string {
  return DEFAULT_ELEMENT;
}
