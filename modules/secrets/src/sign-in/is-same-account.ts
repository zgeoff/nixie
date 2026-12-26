import type { SitesRead } from '../service/own-sites.ts';
import type { GrantName } from './types.ts';

// Whether what a secret has of its own is a sign-in to the grant's account. With no account known,
// nothing says so.
export function isSameAccount(own: SitesRead | undefined, grant: GrantName): boolean {
  const account = own?.kind === 'own' ? own.signIn?.account : undefined;

  return (
    grant.account !== undefined &&
    account?.issuer === grant.account.issuer &&
    account.subject === grant.account.subject
  );
}
