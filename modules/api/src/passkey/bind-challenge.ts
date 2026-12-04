import type { APIContext } from '../types';
import type { ChallengeFor, RequestedChallengeFor } from './challenge-for';

// The check that a requested challenge binds to. A change in the vault turns into the digest of its
// request, which the vault's own binder keys. Null when the vault is off.
export async function bindChallenge(
  context: Pick<APIContext, 'readVaultBinder'>,
  requested: RequestedChallengeFor,
): Promise<ChallengeFor | null> {
  if (requested.kind !== 'vault_write') {
    return requested;
  }

  const binder = context.readVaultBinder?.() ?? null;

  if (binder === null) {
    return null;
  }

  return { kind: 'vault_write', op: requested.request.op, digest: await binder(requested.request) };
}
