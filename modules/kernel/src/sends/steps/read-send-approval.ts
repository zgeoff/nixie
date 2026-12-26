import { toTagged } from '@zgeoff/std';
import type { KernelReadTx, KernelWriteTx } from '../../kernel-parts.ts';
import { readApprovedCard } from '../../questions/read-approved-card.ts';
import type { ActionID, JudgedImpact } from '../../types.ts';
import type { SendRow, SendsDeps } from '../types.ts';

export interface SendApproval {
  // The contacts on the card that the user approved last for the send, or null when the log shows none.
  readonly contacts: JudgedImpact['contacts'] | null;

  // The log's place of that approval, or null when nobody approved the send.
  readonly answeredSeq: number | null;
}

export async function readSendApproval(
  ktx: KernelReadTx | KernelWriteTx,
  deps: Pick<SendsDeps, 'context'>,
  row: SendRow,
): Promise<SendApproval> {
  if (row.answered_at_ms === null) {
    return { contacts: null, answeredSeq: null };
  }

  const card = await readApprovedCard(ktx, deps.context.log, toTagged<ActionID>(row.action_id));

  return { contacts: card?.contacts ?? null, answeredSeq: card?.answeredSeq ?? 0 };
}
