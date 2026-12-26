import type { KernelWriteTx } from '../../kernel-parts.ts';
import type { SendRow, SendsDeps, UnknownReason } from '../types.ts';
import { writeSendOutcome } from './write-send-outcome.ts';
import { writeUnresolved } from './write-unresolved.ts';

export interface Stuck {
  readonly why: string;
  readonly reason: UnknownReason;
}

// Ends a send that no attempt can carry on. Only one that may have gone leaves something to settle.
export function writeStuck(
  ktx: KernelWriteTx,
  deps: SendsDeps,
  row: SendRow,
  stuck: Stuck,
): Promise<void> {
  return row.may_have_gone === 0
    ? writeSendOutcome(ktx, deps, row, {
        kind: 'failed',
        reason: `${stuck.why}, so nothing was sent`,
      })
    : writeUnresolved(ktx, deps, row, { reason: stuck.reason });
}
