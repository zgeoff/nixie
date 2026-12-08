export type WalletRecordKind =
  | 'wallet.budget_set'
  | 'purchase.submitting'
  | 'purchase.recorded'
  | 'purchase.cancelled'
  | 'purchase.not_charged';

export type WalletErasableRecordKind = 'purchase.recorded';

declare module '@heynixie/log/records' {
  // oxlint-disable-next-line typescript/no-empty-interface -- the merge adds the kinds above to the registry
  interface RecordKinds extends Record<WalletRecordKind, true> {}

  // oxlint-disable-next-line typescript/no-empty-interface -- the merge adds the kinds above to the registry
  interface ErasableRecordKinds extends Record<WalletErasableRecordKind, true> {}
}
