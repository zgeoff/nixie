// oxlint-disable new-cap -- oRPC names a procedure's typed errors by their upper-case codes
import { mockImplementer } from './mock-implementer';
import { requireMockSession } from './require-mock-session';
import { vaultStore } from './vault-store';
import { walletStore } from './wallet-store';

const wallet = mockImplementer.wallet;

export const mockWalletProcedures = {
  spending: wallet.spending.handler((options) => {
    requireMockSession(options.context.sessionToken, options.errors.UNAUTHORIZED);

    const month = options.input.month;

    const counted = walletStore.purchases
      .all()
      .filter((purchase) => purchase.at.startsWith(month) && purchase.status !== 'not_charged');

    const priced = counted.filter((purchase) => purchase.charged !== null);

    const cards = vaultStore.entries
      .all()
      .filter((entry) => entry.kind === 'card' && entry.state !== 'forgotten')
      .map((entry) => ({
        shortID: entry.account,
        label: entry.label,
        spent: sum(priced.filter((purchase) => purchase.card === entry.account)),
      }));

    const held = new Set(cards.map((card) => card.shortID));

    const merchants = [...new Set(priced.map((purchase) => purchase.merchant))]
      .map((merchant) => {
        const rows = priced.filter((purchase) => purchase.merchant === merchant);

        return { merchant, spent: sum(rows), purchases: rows.length };
      })
      .toSorted((left, right) => Number(right.spent) - Number(left.spent));

    return {
      cards: [
        ...cards,
        {
          shortID: null,
          label: 'Forgotten cards',
          spent: sum(
            priced.filter((purchase) => purchase.card === null || !held.has(purchase.card)),
          ),
        },
      ],
      merchants,
      unpriced: counted.length - priced.length,
    };
  }),

  purchases: wallet.purchases.handler((options) => {
    requireMockSession(options.context.sessionToken, options.errors.UNAUTHORIZED);

    const all = walletStore.purchases
      .all()
      .toSorted((left, right) => (left.at < right.at ? 1 : -1));

    const start =
      options.input.before === null
        ? 0
        : all.findIndex((purchase) => purchase.shortID === options.input.before) + 1;

    return { purchases: all.slice(start, start + 50), next: null };
  }),

  markNotCharged: wallet.markNotCharged.handler(async (options) => {
    requireMockSession(options.context.sessionToken, options.errors.UNAUTHORIZED);

    const purchase = walletStore.purchases.findFirst((query) =>
      query.where({ shortID: options.input.purchase }),
    );

    if (purchase === undefined) {
      throw options.errors.UNKNOWN_PURCHASE();
    }

    if (purchase.status !== 'unconfirmed') {
      throw options.errors.NOT_UNCONFIRMED();
    }

    await walletStore.purchases.update(purchase, {
      data: (draft) => {
        draft.status = 'not_charged';
      },
    });

    return {};
  }),
};

function sum(rows: readonly { readonly charged: string | null }[]): string {
  return rows.reduce((total, row) => total + Number(row.charged ?? 0), 0).toFixed(2);
}
