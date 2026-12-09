import { buildVaultMarker } from './build-vault-marker';
import { collectGuardedSecrets } from './collect-guarded-secrets';
import type { SecretHolder } from './make-secret-holder-reader';

interface HolderEntry {
  readonly kind: string;
  readonly account: string;
}

// The holders that one entry's opened secret makes, each with the marker that names the entry
export function collectSecretHolders(
  entry: HolderEntry,
  secret: string,
  origins: readonly string[],
): readonly SecretHolder[] {
  return collectGuardedSecrets(entry.kind, secret).map((guarded) => ({
    secret: guarded.secret,
    isCardCode: guarded.isCardCode,
    part: guarded.part,
    origins,
    marker: buildVaultMarker(guarded.part, entry.account),
  }));
}
