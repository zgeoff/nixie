import { writeRecords } from '@heynixie/log/records';
import { purchaseSubmittingCodec } from '../record/purchase-submitting-codec';
import type { WalletContext } from '../types';

export type SubmittingPurchase = ReturnType<typeof purchaseSubmittingCodec.parse>;

export interface SubmittingFacts {
  readonly taskID: string;
  readonly submitting: SubmittingPurchase;
}

// Writes the record that comes before the guest is asked to submit, on the thread of the action's
// task. An attempt that a crash cut short with this record is an unknown outcome.
export async function writePurchaseSubmitting(
  context: WalletContext,
  facts: SubmittingFacts,
): Promise<void> {
  await writeRecords(context.log, [
    {
      kind: purchaseSubmittingCodec.kind,
      definitions: context.definitions(),
      thread: facts.taskID,
      payload: purchaseSubmittingCodec.encode(facts.submitting),
    },
  ]);
}
