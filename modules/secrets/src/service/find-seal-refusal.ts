import { isTyped } from '../binding/is-typed.ts';
import type { SecretOptions } from './attach-use.ts';
import type { SitesRead } from './own-sites.ts';
import { pickSites } from './pick-sites.ts';

// Why a secret with these sites can't be sealed, or null when it can. A sealed one opens for one
// action at a time, so nixie could never send it in a request, or renew it.
export function findSealRefusal(
  own: SitesRead,
  options: Pick<SecretOptions, 'releaseSites' | 'signIn' | 'sites'> | undefined,
): string | null {
  const sites = pickSites(own, options);
  const signIn = (own.kind === 'own' ? own.signIn : undefined) ?? options?.signIn;

  if (sites === null || !isTyped(sites)) {
    return 'only a secret that nixie types into a page can be sealed';
  }

  return signIn === undefined ? null : 'a secret that comes from a sign-in can’t be sealed';
}
