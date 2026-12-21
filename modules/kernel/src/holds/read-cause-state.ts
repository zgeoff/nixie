import { readStoppedCause } from '../act/read-stopped-cause.ts';
import type { SubjectRef } from '../core-tier/types.ts';
import type { KernelReadTx, KernelWriteTx } from '../kernel-parts.ts';
import type { CauseState, Hold } from '../types.ts';
import { EVERYTHING } from './constants.ts';
import { readHolds } from './read-holds.ts';

export async function readCauseState(
  ktx: KernelReadTx | KernelWriteTx,
  cause: readonly SubjectRef[],
): Promise<CauseState> {
  const stopped = await readStoppedCause(ktx, cause);
  const holds = await readHolds(ktx, cause);

  return { stopped, held: pickHeld(holds) };
}

// A hold on a subject of the cause comes ahead of a pause of all of nixie, so work that goes on
// through the pause still sees the hold on its own subject.
function pickHeld(holds: readonly Hold[]): SubjectRef | null {
  const own = holds.find((hold) => hold.subject.type !== EVERYTHING.type);

  return (own ?? holds[0])?.subject ?? null;
}
