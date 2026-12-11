import type { WriteCaller } from './types';

// The notice that a write joins: the conversation's writes of one turn share one, and a task run's
// writes share one of their own.
export function buildWriteNoticeKey(caller: WriteCaller, newestMessage: number | null): string {
  return caller.origin === 'conversation' && newestMessage !== null
    ? `turn/${caller.thread}/${String(newestMessage)}`
    : `run/${caller.runID}`;
}
