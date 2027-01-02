import type { UseLimit } from '@heynixie/kernel';
import type { IsTrigger, OperationsFor } from '../runs/pick-allowed.ts';

// What a wait hears by: the kind of thread that hears it, the kind of another thread that set it, or
// null, and the only things a firing may use.
export interface WaitGrant {
  readonly kind: string;
  readonly ceilingKind: string | null;
  readonly onlyUses: readonly UseLimit[];
}

// The triggers a wait may hear now: those in its kind's column and in the ceiling's. The table is
// read as it is now, so a row that goes takes the right with it, and one that comes back brings it
// back.
export function pickWaitTriggers(
  grant: Omit<WaitGrant, 'onlyUses'>,
  operationsFor: OperationsFor,
  isTrigger: IsTrigger,
): string[] {
  const ceiling = grant.ceilingKind === null ? null : operationsFor(grant.ceilingKind);

  return operationsFor(grant.kind).filter(
    (name) => isTrigger(name) && (ceiling === null || ceiling.includes(name)),
  );
}
