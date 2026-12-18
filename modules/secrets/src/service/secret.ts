import { useKey } from '@heynixie/kernel';
import { SECRETS_SERVICE, attachKey } from './attach-key.ts';
import type { Attachable, SecretHandle, SecretOptions } from './attach-key.ts';

interface SecretUse extends Attachable {
  readonly service: typeof SECRETS_SERVICE;
  readonly [useKey]: { readonly bind: (binding: object) => () => void };
}

// The secrets a feature keeps and uses without ever holding one.
export function secret(options: SecretOptions): SecretHandle & SecretUse {
  const installed: { handle: SecretHandle | null } = { handle: null };

  const getHandle = (): SecretHandle => {
    if (installed.handle === null) {
      throw new Error('these secrets are not installed: turn on secrets() in the plan');
    }

    return installed.handle;
  };

  return {
    service: SECRETS_SERVICE,
    put: (tx, given) => getHandle().put(tx, given),
    remove: (tx, ref) => getHandle().remove(tx, ref),
    list: (tx) => getHandle().list(tx),
    key: (ref) => getHandle().key(ref),
    [useKey]: { bind: () => () => {} },
    [attachKey]: {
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
