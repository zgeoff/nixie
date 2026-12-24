import { useKey } from '@heynixie/kernel';
import { SECRETS_SERVICE, attachUse } from './attach-use.ts';
import type { Attachable, SecretHandle, SecretOptions } from './attach-use.ts';

interface SecretUse extends Attachable {
  readonly service: typeof SECRETS_SERVICE;
  readonly [useKey]: { readonly bind: (binding: object) => () => void };
}

// The secrets a feature keeps and uses without ever holding one.
export function buildSecretUse(options: SecretOptions): SecretHandle & SecretUse {
  const installed: { handle: SecretHandle | null } = { handle: null };

  const getHandle = (): SecretHandle => {
    if (installed.handle === null) {
      throw new Error('these secrets are not installed: turn on secrets.create in the plan');
    }

    return installed.handle;
  };

  return {
    service: SECRETS_SERVICE,
    put: (tx, given) => getHandle().put(tx, given),
    lock: (tx, refs) => getHandle().lock(tx, refs),
    unlock: (tx, ref) => getHandle().unlock(tx, ref),
    remove: (tx, ref) => getHandle().remove(tx, ref),
    list: (tx) => getHandle().list(tx),
    sign: (ref, bytes) => getHandle().sign(ref, bytes),
    seal: (ref) => getHandle().seal(ref),
    [useKey]: { bind: () => () => {} },
    [attachUse]: {
      options,
      attach: (handle) => {
        installed.handle = handle;

        return () => {
          installed.handle = null;
        };
      },
    },
  };
}
