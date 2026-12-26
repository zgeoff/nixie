import type { SecretRef } from '../stored/types.ts';
import { isSameAccount } from './is-same-account.ts';
import type { GrantName, KeptGrants } from './types.ts';

// Another kept sign-in that uses the same grant, or null. One that the provider ended uses none.
export function findSharedGrant(
  grants: KeptGrants,
  grant: GrantName,
  except: string | null,
): SecretRef | null {
  const shared = grants.kept.find((kept) => {
    const own = grants.sites.get(kept.ref);

    return (
      kept.ref !== except &&
      !kept.isEnded &&
      own?.kind === 'own' &&
      own.signIn?.clientID === grant.clientID &&
      isSameAccount(own, grant)
    );
  });

  return shared?.ref ?? null;
}
