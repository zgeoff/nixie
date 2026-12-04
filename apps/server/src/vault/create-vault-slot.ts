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
}

export function createVaultSlot(): VaultSlot {
  const slot: { current: VaultBackend | null } = { current: null };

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
  };
}
