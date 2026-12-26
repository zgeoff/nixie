import type { AllowedBy, WalletReadTx } from '../types.ts';

interface StartedPayment {
  readonly atMs: number;
  readonly allowedBy: AllowedBy;
}

// The note that a payment was about to type the card, or null for one that never got there.
export async function readStarted(
  tx: Pick<WalletReadTx, 'db'>,
  purchaseID: string,
): Promise<StartedPayment | null> {
  const row = await tx.db
    .selectFrom('wallet_started')
    .select(['started_at_ms', 'allowed_by'])
    .where('purchase_id', '=', purchaseID)
    .executeTakeFirst();

  return row === undefined ? null : { atMs: row.started_at_ms, allowedBy: row.allowed_by };
}
