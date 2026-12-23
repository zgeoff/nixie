import type { KernelWriteTx } from '../../kernel-parts.ts';
import { defaultSettlesWithinMs } from '../constants.ts';
import { isSendAway } from '../is-send-away.ts';
import type { SendRow, SendsDeps } from '../types.ts';

// Records a send that may have gone and leaves what follows to the worker, for an attempt that nixie
// can't settle now, such as one a crash cut.
export async function writeSendLost(
  ktx: KernelWriteTx,
  deps: SendsDeps,
  row: SendRow,
): Promise<void> {
  const send = deps.context.operations.get(row.operation)?.operation.send;
  const settlesWithinMs = send?.settlesWithinMs ?? defaultSettlesWithinMs;

  await ktx.append({
    kind: 'kernel.send-unknown',
    subject: { type: 'kernel.send', id: row.send_id },
    clear: {
      attempts: row.attempts,
      streak: row.unknown_streak + 1,

      // Only a probe needs the wait. An operation that is away may have one.
      probeAtMs:
        send?.probe !== undefined || isSendAway(deps.context.operations, row)
          ? ktx.nowMs + settlesWithinMs
          : ktx.nowMs,
      reason: null,
    },
  });

  ktx.afterCommit(deps.wake);
}
