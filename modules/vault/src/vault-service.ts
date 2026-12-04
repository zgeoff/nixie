import type { VaultWriteRequest } from '@heynixie/contract';
import type { ErasureHandle } from '@heynixie/log/erasure';
import { createVaultBackend } from './backend/create-vault-backend';
import { readVaultDigest } from './binding/read-vault-digest';
import { forgetEntry } from './entry/forget-entry';
import { readEntries } from './entry/read-entries';
import type { VaultCredentials } from './entry/reveal-entry';
import { revealEntry } from './entry/reveal-entry';
import { writeEntryAdd } from './entry/write-entry-add';
import { writeEntryUpdate } from './entry/write-entry-update';
import type { VaultErasureRequest } from './erasure/start-vault-erasure';
import { readGroups } from './group/read-groups';
import { writeDefaultGroup } from './group/write-default-group';
import { writeGroupAdd } from './group/write-group-add';
import { writeGroupDefault } from './group/write-group-default';
import { writeGroupRemove } from './group/write-group-remove';
import type { VaultContext } from './types';

// What the vault's procedures and the server use: the calls of the user, the backend that the
// credential store reads, and the binder of a passkey tap.
export interface VaultService {
  readonly context: VaultContext;
  readonly backend: ReturnType<typeof createVaultBackend>;
  readonly bind: (request: VaultWriteRequest) => Promise<string>;
  readonly readEntries: () => ReturnType<typeof readEntries>;
  readonly readGroups: () => ReturnType<typeof readGroups>;
  readonly addEntry: (
    request: Parameters<typeof writeEntryAdd>[1],
  ) => ReturnType<typeof writeEntryAdd>;
  readonly updateEntry: (
    request: Parameters<typeof writeEntryUpdate>[1],
  ) => ReturnType<typeof writeEntryUpdate>;
  readonly forgetEntry: (account: string) => ReturnType<typeof forgetEntry>;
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
  const seeding: { done: Promise<void> | null } = { done: null };

  // The definitions snapshot a record needs is not there when the vault part starts, so the first
  // call writes the default group. A failed write clears the memo, so the next call tries again.
  const writeDefaultGroupOnce = async (): Promise<void> => {
    try {
      await writeDefaultGroup(context);
    } catch (error) {
      seeding.done = null;
      throw error;
    }
  };

  const ensureDefaultGroup = (): Promise<void> => {
    seeding.done ??= writeDefaultGroupOnce();

    return seeding.done;
  };

  const afterSeed = async <Result>(run: () => Promise<Result>): Promise<Result> => {
    await ensureDefaultGroup();

    return run();
  };

  return {
    context,
    backend: createVaultBackend(context),
    bind: (request) => readVaultDigest(context.bindingKey, request),
    readEntries: () => afterSeed(() => readEntries(context.log)),
    readGroups: () => afterSeed(() => readGroups(context.log)),
    addEntry: (request) => afterSeed(() => writeEntryAdd(context, request)),
    updateEntry: (request) => afterSeed(() => writeEntryUpdate(context, request)),
    forgetEntry: (account) => forgetEntry(context, bound.handle, account),
    revealEntry: (request) => revealEntry(context, store, request),
    addGroup: (request) => afterSeed(() => writeGroupAdd(context, request)),
    removeGroup: (request) => afterSeed(() => writeGroupRemove(context, request)),
    setDefaultGroup: (request) => afterSeed(() => writeGroupDefault(context, request)),
    bindForget: (handle) => {
      bound.handle = handle;
    },
  };
}
