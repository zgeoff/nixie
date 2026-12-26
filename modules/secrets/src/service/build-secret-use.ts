import { attachUse } from './attach-use.ts';
import type { SecretHandle, SecretOptions } from './attach-use.ts';
import { buildUseParts } from './build-use-parts.ts';
import type { ServiceUseParts } from './build-use-parts.ts';

// The secrets a feature keeps and uses without ever holding one.
export function buildSecretUse(options: SecretOptions): SecretHandle & ServiceUseParts {
  const parts = buildUseParts();

  return {
    ...parts.shared,
    put: (tx, given) => parts.getHandle().put(tx, given),
    [attachUse]: { options, attach: parts.attach },
  };
}
