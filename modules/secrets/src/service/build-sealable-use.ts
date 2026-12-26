import { attachUse } from './attach-use.ts';
import type { SealableHandle, SecretOptions } from './attach-use.ts';
import { buildUseParts } from './build-use-parts.ts';
import type { ServiceUseParts } from './build-use-parts.ts';

// The secrets of the feature that holds the keys, which may seal them under those keys.
export function buildSealableUse(options: SecretOptions): SealableHandle & ServiceUseParts {
  const parts = buildUseParts();

  return {
    ...parts.shared,
    put: (tx, given, key) => parts.getHandle().put(tx, given, key),
    sealUnder: (tx, refs, key) => parts.getHandle().sealUnder(tx, refs, key),
    unseal: (tx, key) => parts.getHandle().unseal(tx, key),
    listSealed: (tx) => parts.getHandle().listSealed(tx),
    readDoesOpen: (tx, key) => parts.getHandle().readDoesOpen(tx, key),
    [attachUse]: { options, isSealable: true, attach: parts.attach },
  };
}
