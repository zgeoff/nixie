import { toErrorFields } from '@heynixie/logger';
import type { HTTPTransportOptions, SignIn } from '../types.ts';
import { pickSessionToken } from './pick-session-token.ts';

// How the request's session token checks. A request without a token, or one the sessions refuse,
// is signed out; a stopping host or a failed check leaves the session as it was. With open, the
// request is no use of the session.
export async function readSignIn(
  request: Request,
  ports: Pick<HTTPTransportOptions, 'log' | 'signedIn'>,
  use: 'call' | 'open' = 'call',
): Promise<SignIn> {
  const presented = pickSessionToken(request.headers);

  if (presented === null) {
    return { kind: 'signed-out' };
  }

  const checked = await ports.signedIn.sessions.check(presented.token, { for: use });

  if (checked.kind === 'refused') {
    await writeRefusal(ports, checked.sessionID);

    return { kind: 'signed-out' };
  }

  if (checked.kind !== 'live') {
    return checked;
  }

  if (checked.sessionID === null) {
    return { kind: 'reader', name: checked.sessionKind };
  }

  return {
    kind: 'signed-in',
    session: {
      sessionID: checked.sessionID,
      sessionKind: checked.sessionKind,
      tokenSource: presented.source,
      token: presented.token,
      lock: checked.lock,
    },
  };
}

// The token is refused whether or not nixie can note it.
async function writeRefusal(
  ports: Pick<HTTPTransportOptions, 'log' | 'signedIn'>,
  sessionID: string | null,
): Promise<void> {
  try {
    await ports.signedIn.recordRefusedToken(sessionID);
  } catch (error) {
    ports.log('web.refusal_not_recorded', { ...toErrorFields(error) }, 'warn');
  }
}
