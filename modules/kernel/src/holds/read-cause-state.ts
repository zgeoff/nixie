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

// A hold on a subject of the cause comes ahead of a hold on all of nixie, so work that goes on
// through a pause still sees the hold on its own subject.
function pickHeld(holds: readonly Hold[]): CauseState['held'] {
  const own = holds.find((hold) => hold.subject.type !== EVERYTHING.type);

  if (own !== undefined) {
    return { subject: own.subject, scope: 'cause' };
  }

  const [all] = holds;

  return all === undefined ? null : { subject: all.subject, scope: 'all' };
}
