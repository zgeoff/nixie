import type { MemoryFeed } from './projections/create-memory-feed.ts';
import type { BoundProjection, EventLog, IDSource, KeyRing, MarkedProjection } from './types.ts';

export interface LogInternals {
  readonly keyRing: KeyRing;
  readonly ids: IDSource;
  readonly projections: readonly BoundProjection[];
  readonly memory: MemoryFeed;
  readonly onMarked: (marked: MarkedProjection) => void;
}

// Lets the import path and derived attachments work through the same log without widening the
// log's public surface.
const internals = new WeakMap<EventLog, LogInternals>();

export function registerLogInternals(log: EventLog, values: LogInternals): void {
  internals.set(log, values);
}

export function findLogInternals(log: EventLog): LogInternals | undefined {
  return internals.get(log);
}
