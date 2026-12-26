import type { AnyMessageType, Message } from '../types.ts';
import { typeKey } from './type-key.ts';

// The type that declared a message, or null once its feature is gone.
export function findMessageType(message: Message): AnyMessageType | null {
  return message[typeKey];
}
