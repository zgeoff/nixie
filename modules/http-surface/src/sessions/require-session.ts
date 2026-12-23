// oxlint-disable new-cap -- oRPC names a procedure's typed errors by their upper-case codes
import type { RequestSession, SignIn } from '../types.ts';
import { requireLockableSession } from './require-lockable-session.ts';
import type { SignInErrors } from './require-signed-in.ts';

// The request's live session, when it is open. A locked one answers SESSION_LOCKED.
export function requireSession(signIn: SignIn, errors: SignInErrors): RequestSession {
  const session = requireLockableSession(signIn, errors);

  if (session.lock !== 'open') {
    throw errors.SESSION_LOCKED();
  }

  return session;
}
