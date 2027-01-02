import { serviceUseMark } from '@heynixie/kernel';
import { SECRETS_SERVICE } from './attach-use.ts';
import type { Attachable, AttachedHandle, SecretHandle, attachUse } from './attach-use.ts';

export interface ServiceUseParts extends Attachable {
  readonly service: typeof SECRETS_SERVICE;
  readonly [serviceUseMark]: { readonly bind: (binding: object) => () => void };
}

interface UseParts {
  // Throws until the service attaches one.
  readonly getHandle: () => AttachedHandle;
  readonly attach: (handle: AttachedHandle) => () => void;

  // What every use has alike, whether its feature may seal its secrets or not.
  readonly shared: Omit<SecretHandle, 'put'> & Omit<ServiceUseParts, typeof attachUse>;
}

export function buildUseParts(): UseParts {
  const installed: { handle: AttachedHandle | null } = { handle: null };

  const getHandle = (): AttachedHandle => {
    if (installed.handle === null) {
      throw new Error('these secrets are not installed: turn on secrets.create in the plan');
    }

    return installed.handle;
  };

  return {
    getHandle,
    attach: (handle) => {
      installed.handle = handle;

      return () => {
        installed.handle = null;
      };
    },
    shared: {
      service: SECRETS_SERVICE,
      remove: (tx, ref, options) => getHandle().remove(tx, ref, options),
      list: (tx) => getHandle().list(tx),
      sign: (ref, bytes) => getHandle().sign(ref, bytes),
      seal: (ref, part, expiryPart) => getHandle().seal(ref, part, expiryPart),
      [serviceUseMark]: { bind: () => () => {} },
    },
  };
}
