import { toTagged } from '@zgeoff/std';
import type { KernelReadTx, KernelWriteTx } from '../../kernel-parts.ts';
import { readApprovedCard } from '../../questions/read-approved-card.ts';
import type { ActionID, JudgedImpact } from '../../types.ts';
import type { SendRow, SendsDeps } from '../types.ts';

// The contacts on the card that the user approved last for the send, or null when nobody approved
// one, or an older nixie kept no list of them, whose approval covers where the send goes now.
export async function readApprovedContacts(
  ktx: KernelReadTx | KernelWriteTx,
  deps: Pick<SendsDeps, 'context'>,
  row: SendRow,
): Promise<JudgedImpact['contacts'] | null> {
  if (row.answered_at_ms === null) {
    return null;
  }

  const card = await readApprovedCard(ktx, deps.context.log, toTagged<ActionID>(row.action_id));

  return card === null ? null : card.contacts;
}
