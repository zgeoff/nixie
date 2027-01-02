import type { ThreadRow } from '../state/read-thread-row.ts';
import { FOLLOWED } from '../state/thread-schemas.ts';
import type { Allowed } from '../types.ts';

// The names in a kind's column of the capabilities table: operations, and triggers to wait for.
export type OperationsFor = (kind: string) => readonly string[];

// Whether a name in a column is a trigger that an installed feature offers.
export type IsTrigger = (name: string) => boolean;

export type AllowedFacts = Pick<ThreadRow, 'kind' | 'followed'>;

// The kind whose column holds the thread: its own, or its starter's when it follows the starter.
export function pickColumnKind(thread: AllowedFacts): string {
  return thread.followed === null ? thread.kind : FOLLOWED.parse(JSON.parse(thread.followed)).kind;
}

// What the thread's column holds. Triggers share the column, so they are kept apart from the
// operations a capability takes.
export function pickAllowed(
  thread: AllowedFacts,
  operationsFor: OperationsFor,
  isTrigger: IsTrigger,
): Allowed {
  const names = operationsFor(pickColumnKind(thread));

  return {
    operations: names.filter((name) => !isTrigger(name)),
    triggers: names.filter((name) => isTrigger(name)),
  };
}
