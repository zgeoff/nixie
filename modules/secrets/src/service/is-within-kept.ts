import type { Binding } from '../types.ts';
import type { KeptSignIn } from './attach-use.ts';
import { isNarrower } from './is-narrower.ts';
import { isSameSignIn } from './is-same-sign-in.ts';
import type { SitesRead } from './own-sites.ts';

interface NextSignIn {
  readonly sites: Binding;
  readonly signIn: KeptSignIn;
}

// Whether a new token of a kept sign-in could go nowhere that the present one can't.
export function isWithinKept(next: NextSignIn, kept: SitesRead): boolean {
  return (
    kept.kind === 'own' &&
    kept.sites !== undefined &&
    kept.signIn !== undefined &&
    isNarrower(next.sites, kept.sites) &&
    isSameSignIn(next.signIn, kept.signIn)
  );
}
