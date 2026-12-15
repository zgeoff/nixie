import {
  accountQueuedToolNames,
  probeVaultEntryChanged,
  readVaultBodyFields,
  vaultEntriesProjection,
  vaultGroupsProjection,
  vaultLockCopiesProjection,
  vaultLockProjection,
} from '@heynixie/vault';
import { walletToolNames } from '@heynixie/wallet';
import { toolActions } from '../action/tool-actions';
import { defineFeature } from '../feature/define-feature';
import type { CorePartValues } from '../part/server-part-values';
import { bodyFieldReader } from '../server/body-field-reader';
import { entryChangeReader } from '../server/entry-change-reader';
import type { AnyPartDeclaration } from '../types';
import type { VaultPart } from './start-vault-part';
import { startVaultPart } from './start-vault-part';
import { startVaultPendingSweep } from './start-vault-pending-sweep';
import { startVaultTapSweep } from './start-vault-tap-sweep';

const runtime = defineFeature({
  id: 'vault',
  history: {
    projections: [
      vaultGroupsProjection,
      vaultEntriesProjection,
      vaultLockProjection,
      vaultLockCopiesProjection,
    ],
  },
  provide: (config) => [
    bodyFieldReader.provide(readVaultBodyFields),
    entryChangeReader.provide((db, request) =>
      config.wallet !== undefined && request.tool === walletToolNames.pay
        ? Promise.resolve(false)
        : probeVaultEntryChanged(db, request),
    ),
  ],
  needs: ['inputs', 'context', 'computer'],
  start: (parts) => {
    const options = parts.get('inputs').options;

    return startVaultPart(
      {
        config: options.config,
        credentials: options.credentials,
        vaultSlot: options.vaultSlot,
        bindingKey: options.secrets.fingerprintKey,
        computer: parts.get('computer'),
        cleanup: options.cleanup,
      },
      parts.get('context').apiContext,
    );
  },
  publish: [
    toolActions.computer.fromRuntime<VaultPart>((vault) => ({
      tools: vault.accounts.tools,
      connectors: new Map(accountQueuedToolNames.map((name) => [name, vault.accounts.connector])),
    })),
  ],
});

export const vaultFeature = {
  ...runtime,
  services: [
    {
      // Writes the group that a deployment with a vault starts with. A record needs the definitions
      // snapshot, which the seed makes.
      name: 'vault_default_group',
      feature: 'vault',
      needs: ['vault', 'definitions_seed'],
      start: (reader) => reader.get('vault').service.writeDefaultGroup(),
    },
    {
      // Writes a notice record for each pending entry that waited past `pending_notice_after`, once
      // at the start and then every hour. It starts after the push notifier, which follows only the
      // records written after it started, so the first sweep's notices reach it.
      name: 'vault_pending_sweep',
      feature: 'vault',
      needs: ['server_parts', 'vault', 'vault_default_group', 'push_notices'],
      start: (reader) => startVaultPendingSweep(reader.get('server_parts'), reader.get('vault')),
    },
    {
      // Drops the key that a tap holds for an action that no longer waits for its attempt.
      name: 'vault_tap_sweep',
      feature: 'vault',
      needs: ['server_parts', 'vault'],
      start: (reader) => startVaultTapSweep(reader.get('server_parts'), reader.get('vault')),
    },
  ] satisfies readonly AnyPartDeclaration<
    CorePartValues & { vault: Awaited<ReturnType<typeof runtime.part.start>> }
  >[],
};
