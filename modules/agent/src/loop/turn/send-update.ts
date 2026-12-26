import type { LoopUpdate } from '../types.ts';
import type { LoopRuntime } from './types.ts';

// Updates are best effort: the event log is the record, so a failing subscriber never stops a turn.
export function sendUpdate(runtime: LoopRuntime, update: LoopUpdate): void {
  try {
    runtime.onUpdate(update);
  } catch {
    // the subscriber's own failure; the turn goes on
  }
}
