import type { APIContext } from '@heynixie/api';
import { apiImplementer, requireCaller } from '@heynixie/api';
// oxlint-disable new-cap -- oRPC names a procedure's typed errors by their upper-case codes
import { formatAmount, formatUSD } from '../read/format-usd';
import { readPurchasePage } from '../read/read-purchase-page';
import type { ListedPurchase } from '../read/read-purchase-page';
import { readSpending } from '../read/read-spending';
import { writePurchaseNotCharged } from '../store/write-purchase-not-charged';
import type { WalletContext, WalletTables } from '../types';

const purchasePageSize = 50;

export interface WalletProcedureInputs {
  readonly context: WalletContext;

  // the vault's entries with their labels opened
  readonly readEntries: () => Promise<
    readonly {
      readonly account: string;
      readonly kind: string;
      readonly state: string;
      readonly label: string | null;
    }[]
  >;
}

// The wallet procedures of a nixie that has the wallet on: what nixie spent in a month, each
// purchase with what allowed it and where it came from, and the mark for an unconfirmed purchase
// that the bank never charged.
export function createWalletProcedures(api: APIContext, inputs: WalletProcedureInputs) {
  const wallet = apiImplementer.wallet;

  return {
    spending: wallet.spending.handler(async (options) => {
      await requireCaller(api, options.context.sessionToken, options.errors.UNAUTHORIZED);

      const entries = await inputs.readEntries();

      const cards = entries
        .filter((entry) => entry.kind === 'card' && entry.state !== 'forgotten')
        .map((entry) => ({ account: entry.account, label: entry.label ?? '' }));

      const spending = await readSpending(inputs.context.log.writer.db, options.input.month, cards);

      return {
        cards: [...spending.cards],
        merchants: [...spending.merchants],
        unpriced: spending.unpriced,
      };
    }),

    purchases: wallet.purchases.handler(async (options) => {
      await requireCaller(api, options.context.sessionToken, options.errors.UNAUTHORIZED);

      const page = await readPurchasePage(inputs.context, {
        limit: purchasePageSize,
        before: options.input.before,
      });

      const entries = await readCardAccounts(inputs);

      return {
        purchases: page.purchases.map((purchase) => toListedPurchase(purchase, entries)),
        next: page.next,
      };
    }),

    markNotCharged: wallet.markNotCharged.handler(async (options) => {
      await requireCaller(api, options.context.sessionToken, options.errors.UNAUTHORIZED);

      const result = await writePurchaseNotCharged(inputs.context, options.input.purchase);

      if (result.kind === 'unknown') {
        throw options.errors.UNKNOWN_PURCHASE();
      }

      if (result.kind === 'not_unconfirmed') {
        throw options.errors.NOT_UNCONFIRMED();
      }

      return {};
    }),
  };
}

// The account of each card that the vault holds, by its fingerprint
async function readCardAccounts(
  inputs: WalletProcedureInputs,
): Promise<ReadonlyMap<string, string>> {
  const rows = await inputs.context.log.writer.db
    .$extendTables<WalletTables>()
    .selectFrom('vault_entries')
    .select(['account', 'fingerprint'])
    .where('kind', '=', 'card')
    .where('state', '!=', 'forgotten')
    .execute();

  return new Map(
    rows.flatMap((row) =>
      row.fingerprint === null ? [] : [[row.fingerprint, row.account] as const],
    ),
  );
}

function toListedPurchase(purchase: ListedPurchase, accounts: ReadonlyMap<string, string>) {
  return {
    shortID: purchase.purchase,
    at: purchase.at,
    merchant: purchase.merchant,
    status: purchase.status,
    item: purchase.item,
    charged:
      purchase.chargedMicros === null
        ? null
        : formatUSD(purchase.chargedMicros).replace(/ USD$/u, ''),
    pageTotal:
      purchase.pageTotalMicros === null
        ? null
        : formatAmount(purchase.pageTotalMicros, purchase.currency),
    card: accounts.get(purchase.card) ?? null,
    repeats: purchase.repeats,
    allowedBy: purchase.allowedBy,
    origin: purchase.origin,
  };
}
