import type { Actor } from '@heynixie/core';
import type { CallOperation, SignIn } from '../types.ts';
import { pickCheckedSession } from './pick-checked-session.ts';
import { pickSessionToken } from './pick-session-token.ts';

interface SignInCheck {
  readonly owner: Actor;
  readonly call: CallOperation;
}

// How the request's session token checks through devices.check. A request without a token, or one
// the feature refuses, is signed out; a stopping host or a failed check leaves the session as it was.
export async function readSignIn(request: Request, check: SignInCheck): Promise<SignIn> {
  const presented = pickSessionToken(request.headers);

  if (presented === null) {
    return { kind: 'signed-out' };
  }

  const result = await check.call('devices.check', { token: presented.token });

  const checked = pickCheckedSession(result);

  if (checked.kind === 'live') {
    return {
      kind: 'signed-in',
      caller: {
        actor: check.owner,
        sessionID: checked.sessionID,
        tokenSource: presented.source,
        token: presented.token,
      },
    };
  }

  return checked.kind === 'refused' ? { kind: 'signed-out' } : checked;
}
