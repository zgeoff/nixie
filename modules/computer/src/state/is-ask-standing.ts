import type { ControlRow } from '../types.ts';

// Whether an ask to take over stands. A lapsed one no longer does, though the worker that ends it
// may not have run yet.
export function isAskStanding(control: ControlRow | null, nowMs: number): boolean {
  return (
    control !== null && control.ask_event_id !== null && (control.ask_lapses_at_ms ?? 0) > nowMs
  );
}
