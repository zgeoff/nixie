import type { ResolveCredential } from '@heynixie/credentials';
import { parseStoredReference } from '@heynixie/credentials';
import type { ModelsConfig, ResolvedProfile } from '../types';

export function resolveModelCredentials(
  config: ModelsConfig,
  resolveCredential: ResolveCredential,
): Readonly<Record<string, ResolvedProfile>> {
  return Object.fromEntries(
    Object.values(config.profiles).map((profile) => [
      profile.id,
      {
        profile,
        credential: resolveProfileCredential(profile.credential, resolveCredential),
      },
    ]),
  );
}

// A stored reference resolves to its name alone: the key may arrive after the start, so a missing
// key is no sign that the sandbox host holds the credential.
function resolveProfileCredential(
  reference: string,
  resolveCredential: ResolveCredential,
): ResolvedProfile['credential'] {
  const name = parseStoredReference(reference);

  return name === null
    ? resolveCredential({ class: 'model', reference })
    : { backend: 'stored', name };
}
