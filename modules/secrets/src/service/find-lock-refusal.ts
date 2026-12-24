import { isTyped } from '../binding/is-typed.ts';
import type { SecretOptions } from './attach-use.ts';
import type { SitesRead } from './own-sites.ts';
import { pickSites } from './pick-sites.ts';

// Why a secret with these sites can't be locked, or null when it can. A lock opens for your own tap
// alone, so nixie could never send the secret in a request, or renew it.
export function findLockRefusal(
  own: SitesRead,
  options: Pick<SecretOptions, 'signIn' | 'sites'> | undefined,
): string | null {
  const sites = pickSites(own, options?.sites);
  const signIn = (own.kind === 'own' ? own.signIn : undefined) ?? options?.signIn;

  if (sites === null || !isTyped(sites)) {
    return 'only a secret that nixie types into a page can be locked';
  }

  return signIn === undefined ? null : 'a secret that comes from a sign-in can’t be locked';
}
