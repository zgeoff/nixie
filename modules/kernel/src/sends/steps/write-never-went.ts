import type { KernelWriteTx } from '../../kernel-parts.ts';
import { tooLateReason } from '../constants.ts';
import type { SendRow, SendsDeps } from '../types.ts';
import { readStanding } from './read-standing.ts';
import { writeSendOutcome } from './write-send-outcome.ts';

// Ends a send whose every attempt was proven missing. One that was to go no more in any case ends for
// that reason, and not for want of tries.
export async function writeNeverWent(
  ktx: KernelWriteTx,
  deps: SendsDeps,
  row: SendRow,
  resolveStartBeforeMs: () => number | null,
): Promise<void> {
  const standing = await readStanding(ktx, deps, row);

  if (standing.isForgotten || standing.isStopped) {
    await writeSendOutcome(ktx, deps, row, {
      kind: 'abandoned',
      by: standing.isForgotten ? 'forget' : 'stop',
    });

    return;
  }

  // Only now, because it can throw, and a stop needs no time to end the send.
  const startBeforeMs = resolveStartBeforeMs();
  const isTooLate = startBeforeMs !== null && deps.context.clock.now() > startBeforeMs;

  await (isTooLate
    ? writeSendOutcome(ktx, deps, row, { kind: 'failed', reason: tooLateReason, tooLate: true })
    : writeSendOutcome(ktx, deps, row, {
        kind: 'failed',
        reason: 'it never arrived, and nixie ran out of tries',
      }));
}
