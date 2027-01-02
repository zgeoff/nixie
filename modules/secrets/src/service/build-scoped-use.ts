import { attachUse } from './attach-use.ts';
import type { ScopedHandle, ScopedSites, SecretOptions } from './attach-use.ts';
import { buildUseParts } from './build-use-parts.ts';
import type { ServiceUseParts } from './build-use-parts.ts';

export function buildScopedUse(
  options: SecretOptions & ScopedSites,
): ScopedHandle & ServiceUseParts {
  const parts = buildUseParts();

  return {
    ...parts.shared,
    put: (tx, given) => parts.getHandle().put(tx, given),
    prepareUpload: (ref, binding, grantID) =>
      parts.getHandle().prepareUpload(ref, binding, grantID),
    sealFor: (ref, binding, grantID) => parts.getHandle().sealFor(ref, binding, grantID),
    cutGrant: (ref, grantID) => {
      parts.getHandle().cutGrant(ref, grantID);
    },
    [attachUse]: { options: { ...options, scoped: options }, attach: parts.attach },
  };
}
