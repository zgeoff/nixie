import type { Policy } from '@heynixie/kernel';
import { pickSessionID } from '../pick-session-id.ts';
import type { DeviceKit } from '../types.ts';
import { isSessionLive } from './is-session-live.ts';
import { readSession } from './read-session.ts';

// The policy asks again as an action commits, so a request let in just before its session ended still
// changes nothing. Only a new action is refused: an approval or a later try of a send is yours, and
// goes on.
export function makeSessionPolicy(kit: DeviceKit, inner: Policy): Policy {
  const readIsEnded = kit.readPort(async (tx, sessionID: string) => {
    const session = await readSession(tx, 'session_id', sessionID);

    return session === undefined || !isSessionLive(session, tx.nowMs);
  });

  return async (wired, input) => {
    const sessionID = input.check.kind === 'new' ? pickSessionID(input.cause) : null;

    if (sessionID === null) {
      return inner(wired, input);
    }

    const isEnded = await readIsEnded(wired, sessionID);

    return isEnded
      ? { kind: 'deny', reason: { text: 'the device that asked is signed out', credits: [] } }
      : inner(wired, input);
  };
}
