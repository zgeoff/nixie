import type { ThreadRow } from '../state/read-thread-row.ts';
import { OPERATION_LIST } from '../state/thread-schemas.ts';
import { pickAllowed, pickColumnKind } from './pick-allowed.ts';
import type { OperationsFor } from './pick-allowed.ts';

// The operations and triggers of the thread's column that the thread itself may not have now, which
// nothing it starts or sets may have either.
export function collectWithheld(
  thread: ThreadRow,
  operationsFor: OperationsFor,
): readonly string[] {
  // Operations and triggers share the column, so this keeps them together.
  const allowed = pickAllowed(thread, operationsFor, () => false);

  const withheld = [
    ...OPERATION_LIST.parse(JSON.parse(thread.withheld)),
    ...operationsFor(pickColumnKind(thread)).filter((name) => !allowed.operations.includes(name)),
  ];

  return [...new Set(withheld)];
}
