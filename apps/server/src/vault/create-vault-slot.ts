import type { SecretGuard } from '@heynixie/connectors/computer';
import { noSecretGuard } from '@heynixie/connectors/computer';
import type { VaultBackend } from '@heynixie/credentials';
import invariant from 'tiny-invariant';

// Where the credential store finds the vault's backend. The server builds the store before the log
// that the vault needs has started, so the vault part binds the backend once the log is up. A server
// with no vault section binds none.
export interface VaultSlot {
  // Binds what `create` makes, unless a start already bound one, and returns the bound backend.
  readonly bind: (create: () => VaultBackend) => VaultBackend;
  readonly read: () => VaultBackend;
  readonly isBound: () => boolean;

  // Binds the guard that keeps a vault secret out of the model's reach, which the computer and the
  // web fetch tool read at each use, because the vault starts after them
  readonly bindGuard: (guard: SecretGuard) => void;

  // the bound guard, or one that keeps nothing out while the vault is off
  readonly readGuard: () => SecretGuard;
}

export function createVaultSlot(): VaultSlot {
  const slot: { current: VaultBackend | null } = { current: null };
  const guard: { current: SecretGuard } = { current: noSecretGuard };

  return {
    bind: (create) => {
      slot.current ??= create();

      return slot.current;
    },
    read: () => {
      invariant(slot.current, 'the vault part binds the vault backend at start');

      return slot.current;
    },
    isBound: () => slot.current !== null,
    bindGuard: (bound) => {
      guard.current = bound;
    },
    readGuard: () => guard.current,
  };
}
