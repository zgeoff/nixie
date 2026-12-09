import type { Projection } from '@heynixie/log/records';
import type { AllowedBy } from '../record/allowed-by-schema';
import { readAllowedBy } from '../record/allowed-by-schema';
import { purchaseCancelledCodec } from '../record/purchase-cancelled-codec';
import { purchaseNotChargedCodec } from '../record/purchase-not-charged-codec';
import { purchaseRecordedCodec } from '../record/purchase-recorded-codec';
import type { WalletTables } from '../types';

// One row per purchase that clicked submit, with its status and the time the assistant cancelled
// it. The item sits in the record, so a forget of the record leaves each amount in its row.
export const walletPurchasesProjection: Projection = {
  table: 'wallet_purchases',
  keyColumn: 'purchase',
  fold: async (tx, record) => {
    const tables = tx.$extendTables<WalletTables>();

    if (record.kind === purchaseRecordedCodec.kind) {
      const recorded = purchaseRecordedCodec.decode(record.payload);
      const allowedBy = readAllowedBy(recorded);

      await tables
        .insertInto('wallet_purchases')
        .values({
          purchase: recorded.purchase,
          action_id: recorded.actionID,
          attempt: recorded.attempt,
          record_sequence: record.sequence,
          recorded_at: recorded.submittedAt ?? record.recordedAt.getTime(),
          amount_micros: recorded.amountMicros,
          currency: recorded.currency,
          page_total_micros: recorded.pageTotalMicros,
          charged_micros: recorded.chargedMicros,
          rate: recorded.rate,
          merchant: recorded.merchant,
          status: recorded.status ?? 'paid',
          allowed_by_kind: allowedBy.kind,
          allowed_by_ref: toAllowedRef(allowedBy),
          allowed_by_revision: allowedBy.kind === 'rule' ? allowedBy.revision : null,
          origin_kind: recorded.origin?.kind ?? null,
          origin_task: recorded.origin?.kind === 'task' ? recorded.origin.task : null,
          card: recorded.card,
          repeats: recorded.repeats,
          cancelled_at: null,
          updated_sequence: record.sequence,
        })
        .onConflict((conflict) => conflict.column('purchase').doNothing())
        .execute();

      return [recorded.purchase];
    }

    if (record.kind === purchaseCancelledCodec.kind) {
      const cancelled = purchaseCancelledCodec.decode(record.payload);

      await tables
        .updateTable('wallet_purchases')
        .set({ cancelled_at: record.recordedAt.getTime(), updated_sequence: record.sequence })
        .where('purchase', '=', cancelled.purchase)
        .where('cancelled_at', 'is', null)
        .execute();

      return [cancelled.purchase];
    }

    if (record.kind === purchaseNotChargedCodec.kind) {
      const marked = purchaseNotChargedCodec.decode(record.payload);

      await tables
        .updateTable('wallet_purchases')
        .set({ status: 'not_charged', updated_sequence: record.sequence })
        .where('purchase', '=', marked.purchase)
        .where('status', '=', 'unconfirmed')
        .execute();

      return [marked.purchase];
    }

    return [];
  },
};

function toAllowedRef(allowedBy: AllowedBy): string | null {
  if (allowedBy.kind === 'rule') {
    return allowedBy.rule;
  }

  return allowedBy.kind === 'approval' ? allowedBy.approval : null;
}
