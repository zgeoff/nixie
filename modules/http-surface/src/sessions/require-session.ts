// oxlint-disable new-cap -- oRPC names a procedure's typed errors by their upper-case codes
import type { RequestSession, SignIn } from '../types.ts';
import { requireSignedIn } from './require-signed-in.ts';
import type { SignInErrors } from './require-signed-in.ts';

// The request's live session. A reader's token has none, so it answers FORBIDDEN.
export function requireSession(signIn: SignIn, errors: SignInErrors): RequestSession {
  const signedIn = requireSignedIn(signIn, errors);

  if (signedIn.kind === 'reader') {
    throw errors.FORBIDDEN();
  }

  return signedIn.session;
}
