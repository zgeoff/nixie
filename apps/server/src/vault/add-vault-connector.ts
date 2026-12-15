import { accountQueuedToolNames } from '@heynixie/vault';
import type { ActionConnectors } from '../types';
import type { VaultPart } from './start-vault-part';

// The queued account tools need the computer and the vault, so the part adds their connector after
// the queue is built. Without a vault, the actions gain nothing.
export function addVaultConnector<Actions extends ActionConnectors>(
  actions: Actions,
  vault: VaultPart | null | undefined,
): Actions {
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
