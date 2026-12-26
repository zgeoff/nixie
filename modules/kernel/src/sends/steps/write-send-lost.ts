import type { KernelWriteTx } from '../../kernel-parts.ts';
import { resolveProbeAt } from '../resolve-probe-at.ts';
import type { SendRow, SendsDeps } from '../types.ts';

// Records a send that may have gone and leaves what follows to the worker, for an attempt that nixie
// can't settle now, such as one a crash cut.
export async function writeSendLost(
  ktx: KernelWriteTx,
  deps: SendsDeps,
  row: SendRow,
): Promise<void> {
  await ktx.append({
    kind: 'kernel.send-unknown',
    subject: { type: 'kernel.send', id: row.send_id },
    clear: {
      attempts: row.attempts,
      streak: row.unknown_streak + 1,
      probeAtMs: resolveProbeAt(deps, row, ktx.nowMs, ktx.nowMs),
      reason: null,
    },
  });

  ktx.afterCommit(deps.wake);
}
