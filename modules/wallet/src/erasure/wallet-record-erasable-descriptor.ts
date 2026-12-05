import type { ErasableDescriptor } from '@heynixie/log/erasure';
import type { WalletErasableRecordKind } from '../record/wallet-record-kind';

// The kinds of the wallet that a record forget may target. The record forget takes them, and the
// forget of a purchase leaves each amount.
export const walletRecordErasableDescriptor = {
  kind: 'record',
  recordKinds: {
    erasable: [],
    forgettable: ['purchase.recorded'] satisfies readonly WalletErasableRecordKind[],
    unforgettable: [],
  },
  legacyEnds: [],
} as const satisfies ErasableDescriptor;
