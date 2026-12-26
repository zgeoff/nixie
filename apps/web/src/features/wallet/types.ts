import type { OutputOf } from '@heynixie/contract';

type WalletRead = OutputOf<'wallet.read'>;

export type ShownPurchase = WalletRead['purchases'][number];

export type PurchaseDetail = NonNullable<WalletRead['page']>['details'][number];

// Where the thread that paid is shown, such as: The task that made it
interface PayerLink {
  readonly label: string;
  readonly to: string;
}

export interface WalletModuleOptions {
  // The page where you add and lock cards.
  readonly cardsPage: string;

  // null for a thread that no page shows
  readonly linkPayer: (threadID: string) => PayerLink | null;
}
