import type { Projection } from '@heynixie/kernel';
import { PURCHASE_KINDS } from '../constants.ts';
import type { WalletTables } from '../types.ts';
import { parseWalletEvent } from './parse-wallet-event.ts';

// Each purchase, with what became of it. A forget of what you bought leaves every row.
export const PURCHASES_PROJECTION: Projection<WalletTables> = {
  name: 'purchases',
  version: 1,
  kinds: Object.values(PURCHASE_KINDS),
  reset: async (db) => {
    await db.deleteFrom('wallet_purchases').execute();
    await db.deleteFrom('wallet_started').execute();
  },
  apply: async (db, event) => {
    const purchaseID = event.subject.id;

    if (event.kind === PURCHASE_KINDS.started) {
      await db
        .insertInto('wallet_started')
        .values({
          purchase_id: purchaseID,
          allowed_by: parseWalletEvent.started(event.clear).allowedBy,
          started_at_ms: event.atMs,
        })
        .onConflict((conflict) => conflict.column('purchase_id').doNothing())
        .execute();
    } else if (event.kind === PURCHASE_KINDS.purchased) {
      const purchased = parseWalletEvent.purchased(event.clear);

      await db
        .insertInto('wallet_purchases')
        .values({
          purchase_id: purchaseID,
          short_id: event.shortID,
          action_id: purchased.actionID,
          thread_id: purchased.threadID,
          item_id: purchased.itemID,
          purchased_at_ms: purchased.purchasedAtMs,
          amount_micros: purchased.amountMicros,
          currency: purchased.currency,
          page_total_micros: purchased.pageTotalMicros,
          charged_micros: purchased.chargedMicros,
          shop: purchased.shop,
          card_id: purchased.cardID,
          status: purchased.status,
          allowed_by: purchased.allowedBy,
          repeats: purchased.repeats,
          cancelled_at_ms: null,
          seq: event.seq,
        })
        .execute();
    } else if (event.kind === PURCHASE_KINDS.cancelled) {
      // The first time stays.
      await db
        .updateTable('wallet_purchases')
        .set({ cancelled_at_ms: event.atMs })
        .where('purchase_id', '=', purchaseID)
        .where('cancelled_at_ms', 'is', null)
        .execute();
    } else if (event.kind === PURCHASE_KINDS.paid) {
      await db
        .updateTable('wallet_purchases')
        .set({ status: 'paid' })
        .where('purchase_id', '=', purchaseID)
        .where('status', '=', 'unconfirmed')
        .execute();
    } else if (event.kind === PURCHASE_KINDS.notCharged) {
      await db
        .updateTable('wallet_purchases')
        .set({ status: 'not-charged' })
        .where('purchase_id', '=', purchaseID)
        .where('status', '=', 'unconfirmed')
        .execute();
    }
  },

  // None of these events holds a word.
  forget: () => Promise.resolve(),
};
