import type { RecordedMessage } from '@heynixie/threads';

// Whether the user said it, typed or heard. Words they pasted in count as theirs.
export function isFromUser(message: Pick<RecordedMessage, 'from'>): boolean {
  return message.from.kind === 'user' || message.from.kind === 'heard';
}
