import type { IsTrigger, OperationsFor } from '../runs/pick-allowed.ts';

// What a wait hears by: the waiter's kind of thread, the narrowing it was set with, and the thread
// in its cause, held as a starter is, by its kind and what it was not given.
export interface WaitGrant {
  readonly kind: string;
  readonly operations: readonly string[] | null;
  readonly ceiling: { readonly kind: string; readonly withheld: readonly string[] } | null;
}

// The triggers a wait may hear now: those in its kind's column, inside its narrowing, and in the
// ceiling's column less what the ceiling was not given. The table is read as it is now, so a row
// that goes takes the right with it, and one that comes back brings it back.
export function pickWaitTriggers(
  grant: WaitGrant,
  operationsFor: OperationsFor,
  isTrigger: IsTrigger,
): string[] {
  const ceiling = grant.ceiling;
  const ceilingColumn = ceiling === null ? null : operationsFor(ceiling.kind);

  return operationsFor(grant.kind).filter(
    (name) =>
      isTrigger(name) &&
      (grant.operations === null || grant.operations.includes(name)) &&
      (ceiling === null ||
        ((ceilingColumn?.includes(name) ?? false) && !ceiling.withheld.includes(name))),
  );
}
