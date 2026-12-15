import {
  accountQueuedToolNames,
  buildPaymentCards,
  probeVaultEntryChanged,
  readVaultBodyFields,
  vaultEntriesProjection,
  vaultGroupsProjection,
  vaultLockCopiesProjection,
  vaultLockProjection,
} from '@heynixie/vault';
import { toolActions } from '../action/tool-actions';
import { desktop } from '../computer/desktop';
import { defineFeature } from '../feature/define-feature';
import { bodyFieldReader } from '../server/body-field-reader';
import { entryChangeReader } from '../server/entry-change-reader';
import { paymentCards } from '../wallet/payment-cards';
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
  needs: ['inputs', 'context'],
  consumes: [desktop],
  start: (parts, read) => {
    const options = parts.get('inputs').options;

    return startVaultPart(
      {
        config: options.config,
        credentials: options.credentials,
        vaultSlot: options.vaultSlot,
        bindingKey: options.secrets.fingerprintKey,
        computer: desktop.get(read()),
        cleanup: options.cleanup,
      },
      parts.get('context').apiContext,
    );
  },
  offers: [
    paymentCards.from<VaultPart>((vault) => buildPaymentCards(vault.service)),
    toolActions.computer.from<VaultPart>((vault) => ({
      tools: vault.accounts.tools,
      connectors: new Map(accountQueuedToolNames.map((name) => [name, vault.accounts.connector])),
    })),
  ],
});
