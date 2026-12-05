import { readBudgetStatuses } from '@heynixie/budgets';
import type { BudgetsContext } from '@heynixie/budgets';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { z } from 'zod';
import { formatAmount, formatUSD } from '../read/format-usd';
import { readCardLifts } from '../read/read-card-lifts';
import type { ListedPurchase } from '../read/read-purchase-page';
import { readPurchasePage, readRepeatingPurchases } from '../read/read-purchase-page';
import { readWalletCards } from '../read/read-wallet-cards';
import type { WalletContext } from '../types';
import { walletDeclarations } from './wallet-declarations';
import { walletToolNames } from './wallet-tool-names';

export interface WalletReadOptions {
  readonly context: WalletContext;
  readonly budgets: BudgetsContext;

  // the vault's entries with their labels opened
  readonly readEntries: () => Promise<Parameters<typeof readWalletCards>[0]['entries']>;
}

const inputSchema = z.strictObject({
  limit: z.int().min(1).max(50).exactOptional(),
  before: z.string().exactOptional(),
});

const defaultLimit = 20;

// wallet.read: the cards with this month's budget figures, the lifts that name a card's budget,
// the purchases, and the repeating purchases that no one cancelled. Each item the assistant bought
// reads from its purchase record, so the call's own record keeps the result without the items.
export function buildWalletReadTool(options: WalletReadOptions): ToolDefinition {
  return {
    name: walletToolNames.read,
    description:
      'Lists the payment cards in your vault with this month’s budget for each, the rules ' +
      'that let you pay with a card without asking, the purchases you made with them and the ' +
      'repeating purchases you have not cancelled. Use it to see which card to pay with and how ' +
      'much room its budget has left. liftBudget is what the card’s budget allows in a month, ' +
      'liftSpent what your purchases without asking have used, left what remains for them, and ' +
      'approvedSpent what {{ owner.name }} approved on top. When next is not null, older ' +
      'purchases are left. To mark a repeating purchase as cancelled after you cancelled it on ' +
      'the merchant’s site, use wallet.cancel.',
    input: {
      type: 'object',
      properties: {
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: 50,
          description: 'The most purchases to return, from 1 to 50. Leave it out for 20.',
        },
        before: {
          type: 'string',
          description:
            "The page before's next value, to read older purchases. Leave it out to start at " +
            'the newest.',
        },
      },
      additionalProperties: false,
    },
    output: {
      type: 'object',
      properties: {
        cards: { type: 'array', items: { type: 'object' } },
        lifts: { type: 'array', items: { type: 'object' } },
        purchases: { type: 'array', items: { type: 'object' } },
        subscriptions: { type: 'array', items: { type: 'object' } },
        next: { type: ['string', 'null'] },
      },
      required: ['cards', 'lifts', 'purchases', 'subscriptions', 'next'],
      additionalProperties: false,
    },
    declaration: walletDeclarations.read,
    execution: 'direct',
    run: async (call) => {
      const parsed = inputSchema.safeParse(call.input);

      if (!parsed.success) {
        return { status: 'error', message: z.prettifyError(parsed.error) };
      }

      const db = options.context.log.writer.db;

      const entries = await options.readEntries();
      const statuses = await readBudgetStatuses(db, options.budgets);
      const cards = await readWalletCards({ entries, statuses, db });
      const lifts = await readCardLifts(db, entries, options.context.clock.now());

      const page = await readPurchasePage(options.context, {
        limit: parsed.data.limit ?? defaultLimit,
        before: parsed.data.before ?? null,
      });

      const repeating = await readRepeatingPurchases(options.context);

      const liftsJSON = lifts.map((lift) => ({
        card: lift.card,
        merchants: [...lift.merchants],
        perAction: formatUSD(Math.round(lift.perActionDollars * 1_000_000)),
      }));

      const purchases = page.purchases.map((purchase) => toPurchaseJSON(purchase));

      const subscriptions = repeating.map((purchase) => ({
        purchase: purchase.purchase,
        merchant: purchase.merchant,
        item: purchase.item,
        repeats: purchase.repeats,
        charged: formatUSD(purchase.chargedMicros),
      }));

      const cardsJSON = cards.map((card) => ({
        card: card.card,
        label: card.label,
        group: card.group,
        isLocked: card.isLocked,
        month: { ...card.month },
      }));

      return {
        status: 'ok',
        result: {
          cards: cardsJSON,
          lifts: liftsJSON,
          purchases,
          subscriptions,
          next: page.next,
        },
        record: {
          cards: cardsJSON,
          lifts: liftsJSON,
          purchases: purchases.map((purchase) => omitItem(purchase)),
          subscriptions: subscriptions.map((purchase) => omitItem(purchase)),
          next: page.next,
        },
      };
    },
  };
}

function toPurchaseJSON(purchase: ListedPurchase) {
  return {
    purchase: purchase.purchase,
    at: purchase.at,
    merchant: purchase.merchant,
    amount: formatAmount(purchase.amountMicros, purchase.currency),
    charged: formatUSD(purchase.chargedMicros),
    item: purchase.item,
    approval: purchase.approval,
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
