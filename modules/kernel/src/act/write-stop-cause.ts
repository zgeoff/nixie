import type { SubjectRef } from '../core-tier/types.ts';
import type { KernelWriteTx } from '../kernel-parts.ts';
import type { CauseStopped } from '../types.ts';
import { CAUSE_STOPPED } from './constants.ts';
import type { ActDeps } from './types.ts';

// Stops a cause in the caller's transaction: records the stop, withdraws its open questions and
// abandons its sends whose next step is an attempt or that are still working. From then on every capability in the cause is revoked.
export async function writeStopCause(
  deps: ActDeps,
  ktx: KernelWriteTx,
  cause: SubjectRef,
): Promise<CauseStopped> {
  await ktx.append({
    kind: CAUSE_STOPPED,
    subject: { type: 'kernel.stop', id: ktx.newID() },
    clear: { cause: { type: cause.type, id: cause.id }, stoppedAtMs: ktx.nowMs },
    payload: {},
  });

  const parts = deps.parts();

  const withdrawnQuestions = await parts.questions.withdraw(ktx, { kind: 'stop', cause }, []);
  const abandonedSends = await parts.sends.abandonForCause(ktx, cause);

  ktx.afterCommit(() => {
    deps.context.grants.abort(cause);
  });

  return {
    withdrawnQuestions,
    abandonedSends,
    revokedCapabilities: deps.context.grants.readCount(cause),
  };
}
