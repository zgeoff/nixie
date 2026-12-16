import type { CallOperation, Caller } from '../types.ts';
import type { CheckedSession } from './pick-checked-session.ts';
import { pickCheckedSession } from './pick-checked-session.ts';

// How the caller's session checks now, as v1's stream watch did, so a revoked or lapsed session's
// stream ends. A live answer for another session reads as refused.
export async function probeSession(call: CallOperation, caller: Caller): Promise<CheckedSession> {
  const result = await call('devices.check', { token: caller.token });

  const checked = pickCheckedSession(result);

  return checked.kind === 'live' && checked.sessionID !== caller.sessionID
    ? { kind: 'refused' }
    : checked;
}
