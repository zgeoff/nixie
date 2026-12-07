import type { LiveTopic } from '@heynixie/log/records';
import type { VaultRecordKind } from './vault-record-kind';

// The topics each record kind changes, which the server registers with the log
export const vaultRecordTopics = {
  'vault.group_added': ['vault'],
  'vault.group_removed': ['vault'],
  'vault.group_default_set': ['vault'],
  'vault.entry_added': ['vault'],
  'vault.secret_changed': ['vault'],
  'vault.group_changed': ['vault'],
  'vault.origin_added': ['vault'],
  'vault.entry_ready': ['vault'],
  'vault.entry_unsettled': ['vault'],
  'vault.revealed': ['vault'],
  'vault.lock_changed': ['vault'],
  'vault.keys_destroyed': [],
  'vault.lock_salt_made': [],
  'vault.lock_key_set': [],
  'vault.lock_key_removed': [],
  'vault.lock_copy_added': [],
  'vault.lock_copy_replaced': [],
  'vault.lock_copy_removed': [],
  'vault.recovery_copy_replaced': [],
  'account.fill_failed': [],
} as const satisfies Record<VaultRecordKind, readonly LiveTopic[]>;
