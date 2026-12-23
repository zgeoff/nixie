import { parseBinding } from '../binding/parse-binding.ts';
import { parseSecretRef } from '../stored/secrets-for.ts';
import type { Binding } from '../types.ts';
import type { HeldUse, SecretUse } from '../use/types.ts';

export interface MountedSecret {
  readonly sites: Binding;

  // Reads the value for each request, so a file that changed counts at the next one.
  readonly readValue: () => Promise<string>;
}

// Stands for every mounted secret where a kept one has a ref of its own. A kept ref starts with the
// name of a feature, so nothing ever cuts this one off.
const MOUNTED_REF = parseSecretRef('/mounted');

export function buildMountedUse(mounted: MountedSecret): HeldUse {
  const use: SecretUse = {
    ref: MOUNTED_REF,
    binding: parseBinding(mounted.sites),
    source: {
      read: async () => {
        const value = await mounted.readValue();

        return { kind: 'present', value };
      },
    },
  };

  return { ref: use.ref, readUse: () => Promise.resolve(use) };
}
