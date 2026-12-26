import type { KernelWriteTx } from '../../kernel-parts.ts';
import type { SendRow, SendsDeps } from '../types.ts';

// Looks at work that goes on again later.
export async function writeSendWorking(
  ktx: KernelWriteTx,
  deps: SendsDeps,
  row: SendRow,
  lookAtMs: number,
): Promise<void> {
  await ktx.append({
    kind: 'kernel.send-working',
    subject: { type: 'kernel.send', id: row.send_id },
    clear: { attempt: row.attempts, lookAtMs },
  });

  ktx.afterCommit(deps.wake);
}
