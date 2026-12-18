import type { LiveHub } from '../live/create-live-hub.ts';
import type { Caller, TransportPorts } from '../types.ts';

// Checks every open session again, after an action that may have ended one, and ends what each ended
// session holds open. Answers whether the caller's own session ended.
export async function writeEndedSessions(
  ports: TransportPorts,
  hub: LiveHub,
  caller: Caller,
): Promise<boolean> {
  const callers = new Map([[caller.sessionID, caller]]);

  for (const open of hub.collectCallers()) {
    callers.set(open.sessionID, open);
  }

  let hasCallerEnded = false;

  for (const checked of callers.values()) {
    const session = await ports.sessions.check(checked.token);

    if (session.kind === 'refused') {
      hub.endSession(checked.sessionID);

      hasCallerEnded ||= checked.sessionID === caller.sessionID;
    }
  }

  return hasCallerEnded;
}
