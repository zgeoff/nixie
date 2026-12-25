import type { Message } from './types.ts';

export function isFromUser(message: Pick<Message, 'from'>): boolean {
  return message.from.kind === 'user' || message.from.kind === 'heard';
}
