import type { ThreadRow } from '../state/read-thread-row.ts';
import { FOLLOWED, OPERATION_LIST, USE_LIMIT_LIST } from '../state/thread-schemas.ts';
import type { Followed } from '../state/thread-schemas.ts';
import type { Allowed } from '../types.ts';

// The names in a kind's column of the capabilities table: operations, and triggers to wait for.
export type OperationsFor = (kind: string) => readonly string[];

// Whether a name in a column is a trigger that an installed feature offers.
export type IsTrigger = (name: string) => boolean;

export type AllowedFacts = Pick<
  ThreadRow,
  'kind' | 'operations' | 'withheld' | 'only_uses' | 'inherited_uses' | 'followed'
>;

// Whose permissions the thread has in place of its own column's, or null.
export function parseFollowed(thread: Pick<ThreadRow, 'followed'>): Followed | null {
  return thread.followed === null ? null : FOLLOWED.parse(JSON.parse(thread.followed));
}

// The kind whose column holds the thread: its own, or its starter's when it follows the starter.
export function pickColumnKind(thread: Pick<ThreadRow, 'kind' | 'followed'>): string {
  return parseFollowed(thread)?.kind ?? thread.kind;
}

// The column is the most a thread may do, and its run and its starter narrow that. Triggers share the
// column, so they are narrowed the same way, and kept apart from the operations a capability takes.
export function pickAllowed(
  thread: AllowedFacts,
  operationsFor: OperationsFor,
  isTrigger: IsTrigger,
): Allowed {
  const withheld = new Set(OPERATION_LIST.parse(JSON.parse(thread.withheld)));

  const own =
    thread.operations === null ? null : OPERATION_LIST.parse(JSON.parse(thread.operations));

  const followed = parseFollowed(thread)?.operations ?? null;

  const names = operationsFor(pickColumnKind(thread)).filter(
    (name) =>
      !withheld.has(name) &&
      (own === null || own.includes(name)) &&
      (followed === null || followed.includes(name)),
  );

  return {
    operations: names.filter((name) => !isTrigger(name)),
    triggers: names.filter((name) => isTrigger(name)),
    onlyUses: [
      ...USE_LIMIT_LIST.parse(JSON.parse(thread.inherited_uses)),
      ...USE_LIMIT_LIST.parse(JSON.parse(thread.only_uses)),
    ],
  };
}
