import type { RequestSession, SessionPort } from '../types.ts';

// Whether the session of a request ended since its token was checked, such as by the action it asked
// for. A check that fails or meets a stop says no, so nobody is signed out for it.
export async function readHasEnded(
  signedIn: SessionPort,
  session: RequestSession,
): Promise<boolean> {
  const checked = await signedIn.sessions.check(session.token, { for: 'open' });

  return checked.kind === 'refused';
}
