import type { ThreadRow } from '../state/read-thread-row.ts';
import { OPERATION_LIST, USE_LIMIT_LIST } from '../state/thread-schemas.ts';
import type { Allowed } from '../types.ts';

// The names in a kind's column of the capabilities table: operations, and triggers to wait for.
export type OperationsFor = (kind: string) => readonly string[];

// Whether a name in a column is a trigger that an installed feature offers.
export type IsTrigger = (name: string) => boolean;

export type AllowedFacts = Pick<
  ThreadRow,
  'kind' | 'operations' | 'withheld' | 'only_uses' | 'inherited_uses'
>;

// The kind's column is the most a thread may do. Its run narrows that, and so does what its starter
// was not given. The starter's onlyUses hold it as well as its run's own. The triggers share the
// column, so they are narrowed the same way, and kept apart from the operations a capability takes.
export function pickAllowed(
  thread: AllowedFacts,
  operationsFor: OperationsFor,
  isTrigger: IsTrigger,
): Allowed {
  const withheld = new Set(OPERATION_LIST.parse(JSON.parse(thread.withheld)));

  const given =
    thread.operations === null ? null : OPERATION_LIST.parse(JSON.parse(thread.operations));

  const names = operationsFor(thread.kind).filter(
    (name) => !withheld.has(name) && (given === null || given.includes(name)),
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
