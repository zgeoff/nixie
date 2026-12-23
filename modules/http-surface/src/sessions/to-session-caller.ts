import type { RequestSession, SessionCaller } from '../types.ts';

export function toSessionCaller(session: RequestSession): SessionCaller {
  return { kind: 'session', sessionID: session.sessionID, sessionKind: session.sessionKind };
}
