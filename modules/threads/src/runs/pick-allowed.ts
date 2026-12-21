import type { ThreadRow } from '../state/read-thread-row.ts';
import { OPERATION_LIST, USE_LIMIT_LIST } from '../state/thread-schemas.ts';
import type { Allowed } from '../types.ts';

// The operations in a kind's column of the capabilities table.
export type OperationsFor = (kind: string) => readonly string[];

export type AllowedFacts = Pick<
  ThreadRow,
  'kind' | 'operations' | 'withheld' | 'only_uses' | 'inherited_uses'
>;

// The kind's column is the most a thread may do. Its run narrows that, and so does what its starter
// was not given. The starter's onlyUses hold it as well as its run's own.
export function pickAllowed(thread: AllowedFacts, operationsFor: OperationsFor): Allowed {
  const withheld = new Set(OPERATION_LIST.parse(JSON.parse(thread.withheld)));

  const given =
    thread.operations === null ? null : OPERATION_LIST.parse(JSON.parse(thread.operations));

  return {
    operations: operationsFor(thread.kind).filter(
      (name) => !withheld.has(name) && (given === null || given.includes(name)),
    ),
    onlyUses: [
      ...USE_LIMIT_LIST.parse(JSON.parse(thread.inherited_uses)),
      ...USE_LIMIT_LIST.parse(JSON.parse(thread.only_uses)),
    ],
  };
}
