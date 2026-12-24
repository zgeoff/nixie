import { useKey } from '@heynixie/kernel';
import { SECRETS_SERVICE, attachUse } from './attach-use.ts';
import type { Attachable, SealableHandle, SecretHandle, SecretOptions } from './attach-use.ts';

interface ServiceUseParts extends Attachable {
  readonly service: typeof SECRETS_SERVICE;
  readonly [useKey]: { readonly bind: (binding: object) => () => void };
}

// The secrets a feature keeps and uses without ever holding one.
export function buildSecretUse(options: SecretOptions): SecretHandle & ServiceUseParts {
  const installed = buildInstalled();

  return {
    ...buildShared(installed),
    put: (tx, given) => installed.getHandle().put(tx, given),
    [attachUse]: { options, attach: installed.attach },
  };
}

// The same for the feature that holds the keys, which may seal its secrets under them.
export function buildSealableUse(options: SecretOptions): SealableHandle & ServiceUseParts {
  const installed = buildInstalled();

  return {
    ...buildShared(installed),
    put: (tx, given, key) => installed.getHandle().put(tx, given, key),
    sealUnder: (tx, refs, key) => installed.getHandle().sealUnder(tx, refs, key),
    unseal: (tx, key) => installed.getHandle().unseal(tx, key),
    listSealed: (tx) => installed.getHandle().listSealed(tx),
    readDoesOpen: (tx, key) => installed.getHandle().readDoesOpen(tx, key),
    [attachUse]: { options, isSealable: true, attach: installed.attach },
  };
}

interface Installed {
  readonly getHandle: () => SealableHandle;
  readonly attach: (handle: SealableHandle) => () => void;
}

function buildInstalled(): Installed {
  const installed: { handle: SealableHandle | null } = { handle: null };

  return {
    getHandle: () => {
      if (installed.handle === null) {
        throw new Error('these secrets are not installed: turn on secrets.create in the plan');
      }

      return installed.handle;
    },
    attach: (handle) => {
      installed.handle = handle;

      return () => {
        installed.handle = null;
      };
    },
  };
}

function buildShared(
  installed: Installed,
): Omit<SecretHandle, 'put'> & Omit<ServiceUseParts, typeof attachUse> {
  return {
    service: SECRETS_SERVICE,
    remove: (tx, ref) => installed.getHandle().remove(tx, ref),
    list: (tx) => installed.getHandle().list(tx),
    sign: (ref, bytes) => installed.getHandle().sign(ref, bytes),
    seal: (ref) => installed.getHandle().seal(ref),
    [useKey]: { bind: () => () => {} },
  };
}
