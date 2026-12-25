import type { ThreadToolUse } from '@heynixie/agent';

// Whether the call still has something to finish. One that a restart cut off runs again under its key.
export function isAtWork(call: Pick<ThreadToolUse, 'outcome'>): boolean {
  return call.outcome === null || call.outcome === 'stopped';
}
