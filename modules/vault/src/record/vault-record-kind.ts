export type VaultRecordKind =
  | 'vault.group_added'
  | 'vault.group_removed'
  | 'vault.group_default_set'
  | 'vault.entry_added'
  | 'vault.secret_changed'
  | 'vault.group_changed'
  | 'vault.origin_added'
  | 'vault.entry_ready'
  | 'vault.entry_unsettled'
  | 'vault.revealed'
  | 'vault.lock_changed'
  | 'vault.keys_destroyed'
  | 'vault.lock_salt_made'
  | 'vault.lock_key_set'
  | 'vault.lock_key_removed'
  | 'vault.lock_copy_added'
  | 'vault.lock_copy_replaced'
  | 'vault.lock_copy_removed'
  | 'vault.recovery_copy_replaced'
  | 'account.fill_failed';

type VaultErasableRecordKind = 'account.fill_failed';

declare module '@heynixie/log/records' {
  // oxlint-disable-next-line typescript/no-empty-interface -- the merge adds the kinds above to the registry
  interface RecordKinds extends Record<VaultRecordKind, true> {}

  // oxlint-disable-next-line typescript/no-empty-interface -- the merge adds the kind above to the registry
  interface ErasableRecordKinds extends Record<VaultErasableRecordKind, true> {}
}
