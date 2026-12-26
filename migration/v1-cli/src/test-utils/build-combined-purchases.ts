import type { V1PurchaseFixture } from '@heynixie/v1-wallet/test-utils';

// The one purchase of the combined source, whose end v1 never learned.
export function buildCombinedPurchases(startsAtMs: number): readonly V1PurchaseFixture[] {
  return [
    {
      purchase: 'p7k2m9x4qd',
      item: 'Two trays of seedlings',
      merchant: 'shop.example',
      atMs: startsAtMs - 3_600_000,
      card: 'print-1',
      chargedMicros: 8_000_000,
      status: 'unconfirmed',
    },
  ];
}
