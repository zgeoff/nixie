export type VaultRecordKind =
  | 'vault.group_added'
  | 'vault.group_removed'
  | 'vault.group_default_set'
  | 'vault.entry_added'
  | 'vault.secret_changed'
  | 'vault.group_changed'
  | 'vault.origin_added'
  | 'vault.revealed';

declare module '@heynixie/log/records' {
  // oxlint-disable-next-line typescript/no-empty-interface -- the merge adds the kinds above to the registry
  interface RecordKinds extends Record<VaultRecordKind, true> {}
}
