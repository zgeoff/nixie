import { SecretRefusedError } from '../secret-refused-error.ts';
import { parseSecretRef } from '../stored/secrets-for.ts';
import type { SecretRef } from '../stored/types.ts';
import { toHolderPrefix } from './to-holder-prefix.ts';
import type { Holder } from './types.ts';

// The ref of a secret that the holder keeps. It throws for one of another feature or type.
export function parseOwnRef(holder: Holder, ref: string): SecretRef {
  if ((holder.holderOf ?? toHolderPrefix)(ref) !== holder.prefix) {
    throw new SecretRefusedError(`there is no such ${holder.options.type}`);
  }

  return parseSecretRef(ref);
}
