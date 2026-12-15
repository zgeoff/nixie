import { startTestAPI } from '@heynixie/api/test-utils';
import type { BindingRef, CredentialSpec, VaultCredentialRef } from '@heynixie/credentials';
import { createTestCredentials } from '@heynixie/credentials/test-utils';
import { createShortID } from '@heynixie/db/database';
import { buildVaultFeatureProcedures } from '../api/build-vault-feature-procedures';
import { buildVaultErasable } from '../erasure/build-vault-erasable';
import { vaultEntryErasableDescriptor } from '../erasure/vault-entry-erasable-descriptor';
import { readLockCopyHolders } from '../lock/read-lock-copy-holders';
import { vaultRecordTopics } from '../record/vault-record-topics';
import { vaultEntriesProjection } from '../store/vault-entries-projection';
import { vaultGroupsProjection } from '../store/vault-groups-projection';
import { vaultLockCopiesProjection } from '../store/vault-lock-copies-projection';
import { vaultLockProjection } from '../store/vault-lock-projection';
import { probeVaultEntryChanged } from '../tool/probe-vault-entry-changed';
import type { VaultContext } from '../types';
import type { VaultService } from '../vault-service';
import { createVaultService } from '../vault-service';

type StartTestAPI = typeof startTestAPI;

// The API of a nixie whose config has the vault section: the vault procedures and the binder of a
// passkey tap are mounted over a real credential store whose vault backend is the vault's, with the
// default group `household` seeded. The runner registers the entry's forget, as the server does.
export async function startTestVault(...args: Parameters<StartTestAPI>) {
  const [settings, options] = args;
  const built: { service: VaultService | null } = { service: null };

  const bindingKey = await crypto.subtle.generateKey({ name: 'HMAC', hash: 'SHA-256' }, false, [
    'sign',
  ]);

  const slot: { service: VaultService | null } = { service: null };

  const credentials = await createTestCredentials({}, undefined, () => {
    if (slot.service === null) {
      throw new Error('the vault service is not built yet');
    }

    return slot.service.backend;
  });

  const store = credentials.store;

  const api = await startTestAPI(settings, {
    ...options,
    features: [...(options?.features ?? []), 'vault'],
    projections: [
      vaultGroupsProjection,
      vaultEntriesProjection,
      vaultLockProjection,
      vaultLockCopiesProjection,
      ...(options?.projections ?? []),
    ],
    recordTopics: [vaultRecordTopics, ...(options?.recordTopics ?? [])],
    extend: (base) => {
      const context: VaultContext = {
        log: base.log,
        clock: base.clock,
        definitions: () => ({ snapshotHash: 'sha256:test' }),
        settings: {
          defaultGroup: 'household',
          pendingNoticeAfterMs: 604_800_000,
          dumpsKept: 50,
          redactMinChars: 8,
        },
        bindingKey,
        createShortID,
      };

      const service = createVaultService(context, store);

      built.service = service;
      slot.service = service;

      const added = options?.extend?.(base);

      return {
        ...added,
        entryChangeReaders: [probeVaultEntryChanged, ...(added?.entryChangeReaders ?? [])],
        readVaultBinder: () => service.bind,
        readVaultLock: () => service.lockReader,
        readLockCopyHolders,
        readRevokeGuards: () => [service.revokeGuard],
        readVaultGroupShortIDs: service.readGroupShortIDs,
        readFeatureProcedures: () => ({
          ...added?.readFeatureProcedures?.(),
          ...buildVaultFeatureProcedures(service),
        }),
      };
    },
  });

  if (built.service === null) {
    throw new Error('the test API did not build the vault service');
  }

  const service = built.service;

  const handle = api.runner.register({
    ...vaultEntryErasableDescriptor,
    ...buildVaultErasable({
      removeCredential: (ref: VaultCredentialRef) => store.removeVault(ref),
      clearSite: (entryID) => service.clearSite(entryID),
    }),
  });

  service.bindForget(handle);

  await service.writeDefaultGroup();

  return Object.assign(api, {
    vault: service,
    store,
    registerVault: (ref: VaultCredentialRef, spec: CredentialSpec): Promise<BindingRef<'vault'>> =>
      store.registerVault(ref, spec),
  });
}
