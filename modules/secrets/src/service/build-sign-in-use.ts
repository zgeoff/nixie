import { serviceUseMark } from '@heynixie/kernel';
import type { Scope, ServiceUse } from '@heynixie/kernel';
import type { SignInOptions } from '../sign-in/types.ts';
import { SECRETS_SERVICE, attachUse } from './attach-use.ts';
import type { Attachable, AttachedHandle, SecretHandle } from './attach-use.ts';

// The sign-ins that you make in your browser for a feature. It never sees a token.
export type SignInHandle = Pick<AttachedHandle, 'begin'> & Omit<SecretHandle, 'put' | 'sign'>;

type Binding<S extends Scope> = Parameters<ServiceUse<string, S>[typeof serviceUseMark]['bind']>[0];

export function buildSignInUse<S extends Scope>(
  options: SignInOptions<S>,
): SignInHandle & Attachable & ServiceUse<typeof SECRETS_SERVICE, S> {
  const installed: { binding: Binding<S> | null; handle: AttachedHandle | null } = {
    binding: null,
    handle: null,
  };

  const getHandle = (): AttachedHandle => {
    if (installed.handle === null) {
      throw new Error('these sign-ins are not installed: turn on secrets.create in the plan');
    }

    return installed.handle;
  };

  const getBinding = (): Binding<S> => {
    if (installed.binding === null) {
      throw new Error('these sign-ins are not bound to a running feature');
    }

    return installed.binding;
  };

  return {
    service: SECRETS_SERVICE,
    begin: (tx, asked) => getHandle().begin(tx, asked),
    remove: (tx, ref) => getHandle().remove(tx, ref),
    list: (tx) => getHandle().list(tx),
    seal: (ref) => getHandle().seal(ref),
    [serviceUseMark]: {
      bind: (binding) => {
        installed.binding = binding;

        return () => {
          installed.binding = null;
        };
      },
    },
    [attachUse]: {
      options: { type: options.type },
      hooks: {
        onSignedIn: (wired, signedIn) =>
          getBinding().runPort(wired, (tx) => options.onSignedIn(tx, signedIn)),
        onFailed: (wired, failed) =>
          getBinding().runPort(wired, (tx) => options.onFailed(tx, failed)),
        onChanged: (wired, changed) =>
          getBinding().runPort(wired, (tx) => options.onChanged(tx, changed)),
      },
      attach: (handle) => {
        installed.handle = handle;

        return () => {
          installed.handle = null;
        };
      },
    },
  };
}
