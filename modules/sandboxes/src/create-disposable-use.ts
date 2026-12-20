import { useKey } from '@heynixie/kernel';
import { attachKey } from './attach-key.ts';
import type { SandboxUse } from './attach-key.ts';
import { SANDBOXES_SERVICE } from './constants.ts';
import { makeDisposableSandboxes } from './life/make-disposable-sandboxes.ts';
import { requireAttached } from './require-attached.ts';
import { toRuntimeSpec } from './to-runtime-spec.ts';
import type { DisposableKind, DisposableSandboxes } from './types.ts';

// A kind of sandbox used once, such as a code run's. List the result in the feature's uses.
export function createDisposableUse(kind: DisposableKind): DisposableSandboxes & SandboxUse {
  const held: { sandboxes: DisposableSandboxes | null } = { sandboxes: null };

  return {
    service: SANDBOXES_SERVICE,
    open: (options) => requireAttached(held.sandboxes).open(options),
    [useKey]: { bind: () => () => {} },
    [attachKey]: {
      kind,
      attach: (host) => {
        held.sandboxes = makeDisposableSandboxes(host.life, kind, host.name, toRuntimeSpec(kind));

        return null;
      },
      release: () => {
        held.sandboxes = null;
      },
    },
  };
}
