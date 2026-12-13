import type { LogRecord } from '@heynixie/log/records';

export function isClockOnly(inbox: readonly LogRecord[]): boolean {
  return inbox.length === 1 && inbox[0]?.kind === 'conversation.clock';
}
