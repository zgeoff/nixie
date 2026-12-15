import {
  accountQueuedToolNames,
  probeVaultEntryChanged,
  readVaultBodyFields,
  vaultEntriesProjection,
  vaultGroupsProjection,
  vaultLockCopiesProjection,
  vaultLockProjection,
} from '@heynixie/vault';
import { toolActions } from '../action/tool-actions';
import { defineFeature } from '../feature/define-feature';
import { bodyFieldReader } from '../server/body-field-reader';
import { entryChangeReader } from '../server/entry-change-reader';
import type { VaultPart } from './start-vault-part';
import { startVaultPart } from './start-vault-part';

export const vaultFeature = defineFeature({
  id: 'vault',
  history: {
    projections: [
      vaultGroupsProjection,
      vaultEntriesProjection,
      vaultLockProjection,
      vaultLockCopiesProjection,
    ],
  },
  provide: () => [
    bodyFieldReader.provide(readVaultBodyFields),
    entryChangeReader.provide((db, request) =>
      request.tool.startsWith('account.')
        ? probeVaultEntryChanged(db, request)
        : Promise.resolve(false),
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
