import invariant from 'tiny-invariant';
import type { KernelWriteTx } from '../../kernel-parts.ts';
import type { SendRow, SendsDeps } from '../types.ts';
import { readSendRow } from './read-send-row.ts';
import { readStanding } from './read-standing.ts';
import { writeSendOutcome } from './write-send-outcome.ts';

export interface NextTry {
  readonly atMs: number;
  readonly isRefusal: boolean;
}

// Queues the next attempt, or gives the send up when its work was stopped or its action forgotten.
export async function writeNextTry(
  ktx: KernelWriteTx,
  deps: SendsDeps,
  tried: SendRow,
  next: NextTry,
): Promise<void> {
  const row = await readSendRow(ktx, tried.send_id);

  invariant(row !== undefined, 'a send that was tried is still recorded');

  const standing = await readStanding(ktx, deps, row);

  if (standing.isForgotten || standing.isStopped) {
    await writeSendOutcome(ktx, deps, row, {
      kind: 'abandoned',
      by: standing.isForgotten ? 'forget' : 'stop',
    });

    return;
  }

  await ktx.append({
    kind: 'kernel.send-retry-scheduled',
    subject: { type: 'kernel.send', id: row.send_id },
    clear: { nextAtMs: next.atMs, isRefusal: next.isRefusal },
  });

  ktx.afterCommit(deps.wake);
}
