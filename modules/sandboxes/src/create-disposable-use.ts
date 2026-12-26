import { serviceUseMark } from '@heynixie/kernel';
import { attachKey } from './attach-key.ts';
import type { KindHost, SandboxUse } from './attach-key.ts';
import { SANDBOXES_SERVICE } from './constants.ts';
import { makeDisposableSandboxes } from './life/make-disposable-sandboxes.ts';
import type { DisposableLife } from './life/make-disposable-sandboxes.ts';
import { requireAttached } from './require-attached.ts';
import { toRuntimeSpec } from './to-runtime-spec.ts';
import type { DisposableKind, DisposableSandboxes, RefusingSandboxes } from './types.ts';

// A kind of sandbox used once, such as a code run's. List the result in the feature's uses.
export function createDisposableUse(
  kind: DisposableKind & { readonly whenFull?: 'wait' },
): DisposableSandboxes & SandboxUse;

// One that refuses when full, or may, answers null then.
export function createDisposableUse(kind: DisposableKind): RefusingSandboxes & SandboxUse;

export function createDisposableUse(kind: DisposableKind): RefusingSandboxes & SandboxUse {
  const held: { host: KindHost | null; sandboxes: DisposableLife | null } = {
    host: null,
    sandboxes: null,
  };

  return {
    service: SANDBOXES_SERVICE,
    open: async (options = {}) => {
      const life = requireAttached(held.sandboxes);

      const opening = await requireAttached(held.host).resolveOpening(options);

      return life.open(opening);
    },
    [serviceUseMark]: { bind: () => () => {} },
    [attachKey]: {
      kind,
      attach: (host) => {
        held.host = host;
        held.sandboxes = makeDisposableSandboxes(host.life, kind, host.name, toRuntimeSpec(kind));

        return null;
      },
      release: () => {
        held.host = null;
        held.sandboxes = null;
      },
    },
  };
}
