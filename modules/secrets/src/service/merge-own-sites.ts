import { parseBinding } from '../binding/parse-binding.ts';
import type { OwnSites, SitesRead } from './own-sites.ts';
import { parseSignIn } from './parse-sign-in.ts';

// What a secret keeps after a put: each part that the put gives, and the kept one for the other.
export function mergeOwnSites(kept: SitesRead, given: OwnSites): OwnSites {
  const before: OwnSites = kept.kind === 'own' ? kept : {};
  const sites = given.sites ?? before.sites;
  const signIn = given.signIn ?? before.signIn;

  return {
    ...(sites === undefined ? {} : { sites: parseBinding(sites) }),
    ...(signIn === undefined ? {} : { signIn: parseSignIn(signIn) }),
  };
}
