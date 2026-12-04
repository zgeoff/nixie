import type { VaultWriteRequest } from '@heynixie/contract';
import type { ErasureHandle } from '@heynixie/log/erasure';
import type { WriteGuard } from '@heynixie/log/records';
import { createVaultBackend } from './backend/create-vault-backend';
import { readVaultDigest } from './binding/read-vault-digest';
import { forgetEntry } from './entry/forget-entry';
import { readEntries } from './entry/read-entries';
import type { VaultCredentials } from './entry/reveal-entry';
import { revealEntry } from './entry/reveal-entry';
import { writeEntryAdd } from './entry/write-entry-add';
import { writeEntryUpdate } from './entry/write-entry-update';
import type { VaultErasureRequest } from './erasure/start-vault-erasure';
import { readGroupShortIDs } from './group/read-group-short-ids';
import { readGroups } from './group/read-groups';
import { writeDefaultGroup } from './group/write-default-group';
import { writeGroupAdd } from './group/write-group-add';
import { writeGroupDefault } from './group/write-group-default';
import { writeGroupRemove } from './group/write-group-remove';
import { sweepVaultKeys } from './seal/sweep-vault-keys';
import type { VaultContext } from './types';

// What the vault's procedures and the server use: the calls of the user, the backend that the
// credential store reads, and the binder of a passkey tap.
export interface VaultService {
  readonly context: VaultContext;
  readonly backend: ReturnType<typeof createVaultBackend>;

  // writes the deployment's first group, once the definitions snapshot that a record needs exists
  readonly writeDefaultGroup: () => Promise<void>;

  // removes the keys that a write that stopped left behind; run it before any write starts
  readonly sweepKeys: () => Promise<readonly string[]>;
  readonly bind: (request: VaultWriteRequest) => Promise<string>;
  readonly readEntries: () => ReturnType<typeof readEntries>;
  readonly readGroups: () => ReturnType<typeof readGroups>;

  // the short ID of each named group, which a rule stores in place of the name
  readonly readGroupShortIDs: typeof readGroupShortIDs;
  readonly addEntry: (
    request: Parameters<typeof writeEntryAdd>[1],
  ) => ReturnType<typeof writeEntryAdd>;
  readonly updateEntry: (
    request: Parameters<typeof writeEntryUpdate>[1],
  ) => ReturnType<typeof writeEntryUpdate>;
  readonly forgetEntry: (account: string, guard: WriteGuard) => ReturnType<typeof forgetEntry>;
  readonly revealEntry: (
    request: Parameters<typeof revealEntry>[2],
  ) => ReturnType<typeof revealEntry>;
  readonly addGroup: (
    request: Parameters<typeof writeGroupAdd>[1],
  ) => ReturnType<typeof writeGroupAdd>;
  readonly removeGroup: (
    request: Parameters<typeof writeGroupRemove>[1],
  ) => ReturnType<typeof writeGroupRemove>;
  readonly setDefaultGroup: (
    request: Parameters<typeof writeGroupDefault>[1],
  ) => ReturnType<typeof writeGroupDefault>;

  // hands the service the runner's handle for an entry, once the runner exists
  readonly bindForget: (handle: ErasureHandle<VaultErasureRequest>) => void;
}

export function createVaultService(context: VaultContext, store: VaultCredentials): VaultService {
  const bound: { handle: ErasureHandle<VaultErasureRequest> | null } = { handle: null };

  return {
    context,
    backend: createVaultBackend(context),
    writeDefaultGroup: () => writeDefaultGroup(context),
    sweepKeys: () => sweepVaultKeys(context),
    bind: (request) => readVaultDigest(context.bindingKey, request),
    readEntries: () => readEntries(context.log),
    readGroups: () => readGroups(context.log),
    readGroupShortIDs,
    addEntry: (request) => writeEntryAdd(context, request),
    updateEntry: (request) => writeEntryUpdate(context, request),
    forgetEntry: (account, guard) => forgetEntry(context, bound.handle, account, guard),
    revealEntry: (request) => revealEntry(context, store, request),
    addGroup: (request) => writeGroupAdd(context, request),
    removeGroup: (request) => writeGroupRemove(context, request),
    setDefaultGroup: (request) => writeGroupDefault(context, request),
    bindForget: (handle) => {
      bound.handle = handle;
    },
  };
}
