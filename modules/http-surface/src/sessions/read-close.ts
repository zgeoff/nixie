import type { LockedBy, RequestSession, SessionPort } from '../types.ts';

export type SessionClose = 'signed-out' | 'locked';

// How the session of a request closed since its token was checked, such as by the action it asked for,
// or null for one that may still do this. A check that fails or meets a stop answers null, so nobody
// is signed out for it.
export async function readClose(
  signedIn: SessionPort,
  session: RequestSession,
  canRun: (lockedBy: Exclude<LockedBy, 'open'>) => boolean,
): Promise<SessionClose | null> {
  const checked = await signedIn.sessions.check(session.token, { for: 'open' });

  if (checked.kind === 'refused') {
    return 'signed-out';
  }

  return checked.kind === 'live' && checked.lock !== 'open' && !canRun(checked.lock)
    ? 'locked'
    : null;
}
