import { accountQueuedToolNames } from '@heynixie/vault';
import type { ActionsWithCoding } from '../coding/add-coding-connectors';
import type { VaultPart } from './start-vault-part';

// The queued account tools need the computer and the vault, so the part adds their connector after
// the queue is built. Without a vault, the actions gain nothing.
export function addVaultConnector(
  actions: ActionsWithCoding,
  vault: VaultPart | null | undefined,
): ActionsWithCoding {
  if (vault === null || vault === undefined) {
    return actions;
  }

  return {
    ...actions,
    connectors: new Map([
      ...actions.connectors,
      ...accountQueuedToolNames.map((name) => [name, vault.accounts.connector] as const),
    ]),
  };
}
