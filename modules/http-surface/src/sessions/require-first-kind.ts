// oxlint-disable new-cap -- oRPC names a procedure's typed errors by their upper-case codes
import type { RequestSession, SessionPort, SignIn } from '../types.ts';
import { requireSession } from './require-session.ts';
import type { SignInErrors } from './require-signed-in.ts';

// The request's live session, when it is one of the user's own browsers. Any other kind, such as a
// wall screen, answers FORBIDDEN.
export function requireFirstKind(
  signedIn: SessionPort,
  signIn: SignIn,
  errors: SignInErrors,
): RequestSession {
  const session = requireSession(signIn, errors);

  if (session.sessionKind !== signedIn.sessionKinds[0].name) {
    throw errors.FORBIDDEN();
  }

  return session;
}
