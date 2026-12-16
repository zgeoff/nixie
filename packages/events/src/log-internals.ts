import type { EventLog, KeyRing, Projection } from './types.ts';

export interface LogInternals {
  readonly keyRing: KeyRing;
  readonly projections: readonly Projection[];
}

// Lets the import path write through the same log without widening the log's public surface.
const internals = new WeakMap<EventLog, LogInternals>();

export function registerLogInternals(log: EventLog, values: LogInternals): void {
  internals.set(log, values);
}

export function findLogInternals(log: EventLog): LogInternals | undefined {
  return internals.get(log);
}
