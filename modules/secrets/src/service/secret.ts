import { useKey } from '@heynixie/kernel';
import { SECRETS_SERVICE, attachKey } from './attach-key.ts';
import type { Attachable, SecretOptions, SecretsPorts } from './attach-key.ts';

export type { SecretOptions } from './attach-key.ts';

// A feature's secrets of one type. No method gives a value back. From the commit of withdraw nobody
// can use a secret, revoke is its last use, and erase ends it.
export type HeldSecret = SecretsPorts;

interface SecretUse extends Attachable {
  readonly service: typeof SECRETS_SERVICE;
  readonly [useKey]: { readonly bind: (binding: object) => () => void };
}

// The secrets a feature keeps and uses without ever holding one.
export function secret(options: SecretOptions): HeldSecret & SecretUse {
  const installed: { ports: SecretsPorts | null } = { ports: null };

  const getPorts = (): SecretsPorts => {
    if (installed.ports === null) {
      throw new Error('these secrets are not installed: turn on secrets() in the plan');
    }

    return installed.ports;
  };

  return {
    service: SECRETS_SERVICE,
    add: (wired, added) => getPorts().add(wired, added),
    list: (wired) => getPorts().list(wired),
    replace: (wired, ref, value, base) => getPorts().replace(wired, ref, value, base),
    fetch: (ref, url, init) => getPorts().fetch(ref, url, init),
    connect: (ref, url, signal) => getPorts().connect(ref, url, signal),
    fillPage: (fill) => getPorts().fillPage(fill),
    withdraw: (wired, ref) => getPorts().withdraw(wired, ref),
    revoke: (ref, signal) => getPorts().revoke(ref, signal),
    erase: (wired, ref) => getPorts().erase(wired, ref),
    [useKey]: { bind: () => () => {} },
    [attachKey]: {
      options,
      attach: (ports) => {
        installed.ports = ports;

        return () => {
          installed.ports = null;
        };
      },
    },
  };
}
