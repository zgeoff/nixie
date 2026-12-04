import invariant from 'tiny-invariant';
import type { BindingRef, CredentialRef, CredentialSpec, VaultCredentialRef } from '../types';
import { createVaultCredentials } from './create-vault-credentials';
import type { VaultCredentials } from './create-vault-credentials';
import type { VaultBackend } from './types';

export interface VaultSectionBinding {
  readonly ref: CredentialRef;
  readonly spec: CredentialSpec;
}

export interface VaultSectionParts {
  readonly backend: (() => VaultBackend) | undefined;
  readonly addBinding: (ref: CredentialRef, spec: CredentialSpec) => string;
  readonly getBinding: (ref: BindingRef) => VaultSectionBinding;
}

export interface VaultStoreSection {
  // A vault entry's binding carries the entry's removal counter, as a database binding does.
  readonly registerVault: (
    ref: VaultCredentialRef,
    spec: CredentialSpec,
  ) => Promise<BindingRef<'vault'>>;

  // The entry's secret for a client that asked for it, or `[secret removed]` once the entry is
  // forgotten. It checks the removal counter under the lock that a removal takes.
  readonly reveal: (binding: BindingRef<'vault'>, device: string) => Promise<string>;

  // Hands the entry's secret to `hand` under the same checks, and refuses with
  // `CredentialRemovedError` when the entry is forgotten. The sign-in broker calls it.
  readonly fill: <Result>(
    binding: BindingRef<'vault'>,
    hand: (secret: string) => Promise<Result> | Result,
  ) => Promise<Result>;

  // Waits for the reveals and fills in flight on a forgotten entry, so its keys can go
  readonly removeVault: (ref: VaultCredentialRef) => Promise<void>;
}

// The vault calls of the credential store. The store calls the backend at the first vault
// credential, so a server can build the store before the log that the vault needs has started.
export function createVaultSection(parts: VaultSectionParts) {
  const holder: { current: VaultCredentials | null } = { current: null };

  const requireVault = (): VaultCredentials => {
    invariant(
      parts.backend !== undefined,
      'a vault credential needs the store to hold a vault backend',
    );

    holder.current ??= createVaultCredentials(parts.backend());

    return holder.current;
  };

  const toHandle = (ref: BindingRef<'vault'>) => {
    const binding = parts.getBinding(ref);

    invariant(binding.ref.backend === 'vault', 'a vault binding names a vault reference');

    return {
      entryID: binding.ref.entryID,
      removalCounter: ref.removalCounter,
      label: binding.spec.label,
    };
  };

  return {
    registerVault: async (
      ref: VaultCredentialRef,
      spec: CredentialSpec,
    ): Promise<BindingRef<'vault'>> => {
      const bindingID = parts.addBinding(ref, spec);

      const removalCounter = await requireVault().readCounter(ref.entryID);

      return { bindingID, backend: 'vault', removalCounter };
    },
    reveal: (binding: BindingRef<'vault'>, device: string) =>
      requireVault().reveal(toHandle(binding), device),
    fill: <Result>(
      binding: BindingRef<'vault'>,
      hand: (secret: string) => Promise<Result> | Result,
    ) => requireVault().fill(toHandle(binding), hand),
    removeVault: (ref: VaultCredentialRef) => requireVault().remove(ref.entryID),
  };
}
