import type { UnsentMessage } from './types.ts';

// The ID after this one: the first, then the first with a count behind it.
export function pickNextID(message: UnsentMessage): string {
  const count = Number(message.clientActionID.slice(message.filesID.length + 1));

  return `${message.filesID}.${String(count + 1)}`;
}
