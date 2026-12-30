import type { OutputOf } from '@heynixie/contract';

type WalletRead = OutputOf<'wallet.read'>;

export type ShownPurchase = WalletRead['purchases'][number];

export type PurchaseDetail = NonNullable<WalletRead['page']>['details'][number];

export interface WalletModuleOptions {
  readonly cardsPage: string;
}
