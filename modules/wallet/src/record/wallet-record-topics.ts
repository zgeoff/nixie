import type { LiveTopic } from '@heynixie/log/records';
import type { WalletRecordKind } from './wallet-record-kind';

// The topics each record kind changes, which the server registers with the log while the wallet is
// on. A card's limit shows in the vault page's list. No page shows a purchase.
export const walletRecordTopics = {
  'wallet.budget_set': ['vault'],
  'purchase.submitting': [],
  'purchase.recorded': [],
  'purchase.cancelled': [],
} as const satisfies Record<WalletRecordKind, readonly LiveTopic[]>;
