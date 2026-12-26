import type { KeptSignIn } from '../service/attach-use.ts';
import { isWithinKept } from '../service/is-within-kept.ts';
import type { KeptGrants, PendingSignIn, SignInFailure } from './types.ts';

// Why the token can't take the place of the sign-in that it renews, or null.
export function findReplaceRefusal(
  grants: KeptGrants,
  pending: PendingSignIn,
  next: KeptSignIn,
): SignInFailure | null {
  if (pending.replaces === undefined) {
    return null;
  }

  if (!grants.kept.some((kept) => kept.ref === pending.replaces)) {
    return 'removal-under-way';
  }

  const own = grants.sites.get(pending.replaces);
  const before = own?.kind === 'own' ? own.signIn?.account : undefined;
  const account = next.account;

  // With no ID token, nobody can tell whose sign-in this is.
  const isOther =
    before !== undefined &&
    account !== undefined &&
    (before.issuer !== account.issuer || before.subject !== account.subject);

  if (isOther) {
    return 'other-account';
  }

  // It may go to fewer places than when you asked, and an older return never gives them back.
  const isWithin = own !== undefined && isWithinKept({ sites: pending.sites, signIn: next }, own);

  return pending.mayWiden || isWithin ? null : 'not-kept';
}
