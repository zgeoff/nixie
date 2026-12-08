import { defineTool, wholeNumber } from '@heynixie/tools/definition';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { z } from 'zod';
import { formatAmount, formatUSD } from '../read/format-usd';
import type { ListedPurchase } from '../read/read-purchase-page';
import { readPurchasePage, readRepeatingPurchases } from '../read/read-purchase-page';
import { readWalletCards } from '../read/read-wallet-cards';
import type { WalletContext } from '../types';
import { walletDeclarations } from './wallet-declarations';
import { walletToolNames } from './wallet-tool-names';

export interface WalletReadOptions {
  readonly context: WalletContext;

  // the vault's entries with their labels opened
  readonly readEntries: () => Promise<Parameters<typeof readWalletCards>[0]['entries']>;
}

const defaultLimit = 20;

const outputSchema = z.strictObject({
  cards: z.array(z.looseObject({})),
  purchases: z.array(z.looseObject({})),
  subscriptions: z.array(z.looseObject({})),
  next: z.string().nullable(),
});

// wallet.read: the cards with what each spent this month, the purchases, and the repeating purchases
// that no one cancelled. Each item the assistant bought reads from its purchase record, so the
// call's own record keeps the result without the items.
export function buildWalletReadTool(options: WalletReadOptions): ToolDefinition {
  return defineTool({
    name: walletToolNames.read,
    description:
      'Lists the payment cards in your vault with what you spent with each this month, the ' +
      'purchases you made with them and the repeating purchases you have not cancelled. Use it ' +
      'to see which card to pay with and what you bought. spent is an estimate in dollars. A ' +
      'purchase with status unconfirmed is one where nixie could not tell whether the money ' +
      'left. When next is not null, older purchases are left. To mark a repeating purchase as ' +
      'cancelled after you cancelled it on the merchant’s site, use wallet.cancel.',
    input: z.strictObject({
      limit: wholeNumber()
        .min(1)
        .max(50)
        .exactOptional()
        .describe('The most purchases to return, from 1 to 50. Leave it out for 20.'),
      before: z
        .string()
        .exactOptional()
        .describe(
          "The page before's next value, to read older purchases. Leave it out to start at the newest.",
        ),
    }),
    output: outputSchema,
    declaration: walletDeclarations.read,
    execution: 'direct',
    run: async (call) => {
      const input = call.input;
      const db = options.context.log.writer.db;

      const entries = await options.readEntries();

      const month = new Date(options.context.clock.now()).toISOString().slice(0, 7);

      const cards = await readWalletCards({ entries, db, month });

      const page = await readPurchasePage(options.context, {
        limit: input.limit ?? defaultLimit,
        before: input.before ?? null,
      });

      const repeating = await readRepeatingPurchases(options.context);

      const purchases = page.purchases.map((purchase) => toPurchaseJSON(purchase));

      const subscriptions = repeating.map((purchase) => ({
        purchase: purchase.purchase,
        merchant: purchase.merchant,
        item: purchase.item,
        repeats: purchase.repeats,
        charged: purchase.chargedMicros === null ? null : formatUSD(purchase.chargedMicros),
      }));

      const cardsJSON = cards.map((card) => ({
        card: card.card,
        label: card.label,
        group: card.group,
        isLocked: card.isLocked,
        spent: card.spent,
      }));

      return {
        status: 'ok',
        result: {
          cards: cardsJSON,
          purchases,
          subscriptions,
          next: page.next,
        },
        record: {
          cards: cardsJSON,
          purchases: purchases.map((purchase) => omitItem(purchase)),
          subscriptions: subscriptions.map((purchase) => omitItem(purchase)),
          next: page.next,
        },
      };
    },
  });
}

function toPurchaseJSON(purchase: ListedPurchase) {
  return {
    purchase: purchase.purchase,
    at: purchase.at,
    merchant: purchase.merchant,
    amount: formatAmount(purchase.amountMicros, purchase.currency),
    charged: purchase.chargedMicros === null ? null : formatUSD(purchase.chargedMicros),
    status: purchase.status,
    item: purchase.item,
    allowedBy: purchase.allowedBy.kind,
    repeats: purchase.repeats,
  };
}

// The call's own record keeps what a purchase shows except its item, which a forget of the
// purchase must erase
function omitItem<Purchase extends { readonly item: string }>(
  purchase: Purchase,
): Omit<Purchase, 'item'> {
  const { item: _item, ...rest } = purchase;

  return rest;
}
