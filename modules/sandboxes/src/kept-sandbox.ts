import { useKey } from '@heynixie/kernel';
import { attachKey } from './attach-key.ts';
import type { KindHost, SandboxUse } from './attach-key.ts';
import { SANDBOXES_SERVICE } from './constants.ts';
import { makeKeptSandboxes } from './life/make-kept-sandboxes.ts';
import type { KeptLife } from './life/make-kept-sandboxes.ts';
import { requireAttached } from './require-attached.ts';
import { toRuntimeSpec } from './to-runtime-spec.ts';
import type { KeptKind, KeptSandboxes } from './types.ts';

// A kind of sandbox that stays, one for each key, such as the desktop or a thread's model guest.
// List the result in the feature's uses.
export function keptSandbox(kind: KeptKind): KeptSandboxes & SandboxUse {
  const held: { host: KindHost | null; kept: KeptLife | null } = { host: null, kept: null };

  return {
    service: SANDBOXES_SERVICE,
    open: (key, options) => requireAttached(held.kept).open(key, options),
    remove: (wired, key) => {
      const host = requireAttached(held.host);

      return host.removeKey(wired, host.name, key);
    },
    [useKey]: { bind: () => () => {} },
    [attachKey]: {
      kind,
      attach: (host) => {
        held.host = host;
        held.kept = makeKeptSandboxes(host.life, kind, host.name, toRuntimeSpec(kind));

        return held.kept;
      },
      release: () => {
        held.host = null;
        held.kept = null;
      },
    },
  };
}
