import type { LiveTopic } from '@heynixie/log/records';
import type { WalletRecordKind } from './wallet-record-kind';

// The topics each record kind changes, which the server registers with the log while the wallet is
// on. The wallet page shows each purchase and its status. A budget record, which an older release
// wrote, changes nothing.
export const walletRecordTopics = {
  'wallet.budget_set': [],
  'purchase.submitting': [],
  'purchase.recorded': ['wallet'],
  'purchase.cancelled': [],
  'purchase.not_charged': ['wallet'],
} as const satisfies Record<WalletRecordKind, readonly LiveTopic[]>;
