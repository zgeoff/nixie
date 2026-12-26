import type { OutputOf } from '@heynixie/contract';

// The wallet with one purchase, of the item you name, or of one that you forgot with null.
export function buildMockWallet(item: string | null): OutputOf<'wallet.read'> {
  return {
    month: '2027-01',
    cards: [],
    purchases: [
      {
        purchaseID: 'purchase-1',
        atMs: 1_800_000_000_000,
        shop: 'shop.example',
        amount: '42.50 AUD',
        charged: '28.31 USD',
        status: 'paid',
        item,
        allowedBy: 'approval',
        repeats: null,
      },
    ],
    repeating: [],
    next: null,
    page: { shops: [], forgottenCards: '0.00 USD', unpriced: 0, details: [] },
  };
}
