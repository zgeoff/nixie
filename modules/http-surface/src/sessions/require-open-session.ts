// oxlint-disable new-cap -- oRPC names a procedure's typed errors by their upper-case codes
import type { RequestSession } from '../types.ts';
import type { SignInErrors } from './require-signed-in.ts';

// The session, when it is open. A locked one answers SESSION_LOCKED.
export function requireOpenSession(session: RequestSession, errors: SignInErrors): RequestSession {
  if (session.lock !== 'open') {
    throw errors.SESSION_LOCKED();
  }

  return session;
}
