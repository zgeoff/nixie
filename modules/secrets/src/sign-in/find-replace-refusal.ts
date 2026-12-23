import type { KeptSignIn } from '../service/attach-use.ts';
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

  return isOther ? 'other-account' : null;
}
