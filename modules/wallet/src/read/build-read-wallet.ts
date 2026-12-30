import { done, invalid } from '@heynixie/kernel';
import { z } from 'zod';
import { HOME_CURRENCY, READS_WALLET } from '../constants.ts';
import { formatAmount } from '../money/format-amount.ts';
import { readItems } from '../state/read-items.ts';
import { readPurchase } from '../state/read-purchase.ts';
import type { PurchaseRow, WalletKit, WalletOptions } from '../types.ts';
import { buildWalletOutput } from './build-wallet-output.ts';
import { collectSpending } from './collect-spending.ts';
import { readMonthPurchases } from './read-month-purchases.ts';
import { readPurchasePage } from './read-purchase-page.ts';
import { readRepeatingPurchases } from './read-repeating-purchases.ts';

const DEFAULT_LIMIT = 20;

const limit = z
  .int()
  .min(1)
  .max(50)
  .exactOptional()
  .describe('The most purchases to return, from 1 to 50. Leave it out for 20.');

const before = z
  .string()
  .meta({ field: 'id', subjectType: 'wallet.purchase' })
  .exactOptional()
  .describe(
    'The next of the page before, to read older purchases. Leave it out to start at the newest.',
  );

const month = z
  .string()
  .regex(/^\d{4}-(?:0[1-9]|1[0-2])$/u)
  .exactOptional();

export function buildReadWallet(
  kit: WalletKit,
  plan: Pick<WalletOptions, 'cards' | 'isOwner' | 'ownerName'>,
) {
  return kit.operation({
    description: [
      'Lists the payment cards in the vault with what you spent with each this month, the purchases that you made with them, and the ones that repeat and that you have not cancelled.',
      'Use it to see which card to pay with and what you bought.',
      'What a card spent is an estimate in dollars.',
      'For an unconfirmed purchase, check the page, a receipt or the shop’s order list. Use wallet_mark_paid if the payment went through or wallet_mark_not_charged if you confirm that it did not.',
      'When next is not null, older purchases are left.',
      "To mark a repeating purchase as cancelled after you cancelled it on the shop's site, use wallet_cancel.",
    ].join(' '),
    input: z.strictObject({
      limit,
      before,
      month: month.describe(
        `Leave it out: only ${plan.ownerName} picks a month, on the Wallet page.`,
      ),
    }),
    output: buildWalletOutput(plan.cards),
    check: (input, tx) =>
      input.month !== undefined && !plan.isOwner(tx.action.actor)
        ? invalid('month', `leave it out, because only ${plan.ownerName} picks a month`)
        : undefined,
    impact: () => READS_WALLET,
    describe: () => ({ sentence: 'Read the wallet', fields: [] }),
    apply: async (tx, input) => {
      const shown = input.month ?? new Date(tx.nowMs).toISOString().slice(0, 7);

      const cards = await plan.cards.listCards(tx.wired);
      const bought = await readMonthPurchases(tx, shown);

      const held = new Set(cards.map((one) => one.entry.id));

      const spending = collectSpending(bought, held);
      const last = input.before === undefined ? null : await readPurchase(tx, input.before);

      const listed = await readPurchasePage(tx, {
        limit: input.limit ?? DEFAULT_LIMIT,
        before: last,
      });

      const repeating = await readRepeatingPurchases(tx);

      const items = await readItems(
        tx,
        [...listed.purchases, ...repeating].map((row) => row.item_id),
      );

      return done({
        month: shown,
        cards: cards.map((one) => ({
          entryID: one.entry.id,
          label: one.label,
          groupID: one.group.id,
          isLocked: one.isLocked,
          spent: formatDollars(spending.perCard.get(one.entry.id) ?? 0),
        })),
        purchases: listed.purchases.map((row) => ({
          purchaseID: row.purchase_id,
          atMs: row.purchased_at_ms,
          shop: row.shop,
          amount: formatAmount(row.amount_micros, row.currency),
          charged: formatCharged(row),
          status: row.status,
          item: items.get(row.item_id) ?? null,
          allowedBy: row.allowed_by,
          repeats: row.repeats,
        })),
        repeating: repeating.map((row) => ({
          purchaseID: row.purchase_id,
          shop: row.shop,
          item: items.get(row.item_id) ?? null,
          repeats: row.repeats,
          charged: formatCharged(row),
        })),
        next: listed.next,
        ...(plan.isOwner(tx.action.actor)
          ? {
              page: {
                shops: spending.shops.map((one) => ({
                  shop: one.shop,
                  spent: formatDollars(one.chargedMicros),
                  purchases: one.purchases,
                })),
                forgottenCards: formatDollars(spending.forgottenMicros),
                unpriced: spending.unpriced,
                details: listed.purchases.map((row) => ({
                  purchaseID: row.purchase_id,
                  pageTotal:
                    row.page_total_micros === null
                      ? null
                      : formatAmount(row.page_total_micros, row.currency),
                  actionID: row.action_id,
                  threadID: row.thread_id,
                })),
              },
            }
          : {}),
      });
    },
  });
}

function formatDollars(micros: number): string {
  return formatAmount(micros, HOME_CURRENCY);
}

function formatCharged(row: Pick<PurchaseRow, 'charged_micros'>): string | null {
  return row.charged_micros === null ? null : formatDollars(row.charged_micros);
}
