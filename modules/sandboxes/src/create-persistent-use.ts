import { useKey } from '@heynixie/kernel';
import { attachKey } from './attach-key.ts';
import type { KindHost, SandboxUse } from './attach-key.ts';
import { SANDBOXES_SERVICE } from './constants.ts';
import { makePersistentSandboxes } from './life/make-persistent-sandboxes.ts';
import type { PersistentLife } from './life/make-persistent-sandboxes.ts';
import { requireAttached } from './require-attached.ts';
import { toRuntimeSpec } from './to-runtime-spec.ts';
import type { PersistentKind, PersistentSandboxes } from './types.ts';

// A kind of sandbox that stays, one for each key, such as a desktop or a thread's model guest.
// List the result in the feature's uses.
export function createPersistentUse(kind: PersistentKind): PersistentSandboxes & SandboxUse {
  const held: { host: KindHost | null; life: PersistentLife | null } = { host: null, life: null };

  return {
    service: SANDBOXES_SERVICE,
    open: (key, options) => requireAttached(held.life).open(key, options),
    remove: (wired, key) => {
      const host = requireAttached(held.host);

      return host.removeKey(wired, host.name, key);
    },
    [useKey]: { bind: () => () => {} },
    [attachKey]: {
      kind,
      attach: (host) => {
        held.host = host;
        held.life = makePersistentSandboxes(host.life, kind, host.name, toRuntimeSpec(kind));

        return held.life;
      },
      release: () => {
        held.host = null;
        held.life = null;
      },
    },
  };
}
