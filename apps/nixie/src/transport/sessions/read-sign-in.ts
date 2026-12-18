import type { SessionPort, SignIn } from '../types.ts';
import { pickSessionToken } from './pick-session-token.ts';

// How the request's session token checks. A request without a token, or one the sessions refuse,
// is signed out; a stopping host or a failed check leaves the session as it was.
export async function readSignIn(request: Request, sessions: SessionPort): Promise<SignIn> {
  const presented = pickSessionToken(request.headers);

  if (presented === null) {
    return { kind: 'signed-out' };
  }

  const checked = await sessions.check(presented.token);

  if (checked.kind === 'live') {
    return {
      kind: 'signed-in',
      caller: {
        sessionID: checked.sessionID,
        capability: checked.capability,
        tokenSource: presented.source,
        token: presented.token,
      },
    };
  }

  return checked.kind === 'refused' ? { kind: 'signed-out' } : checked;
}
