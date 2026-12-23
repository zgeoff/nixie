import { oc } from '@orpc/contract';

const stopped = { message: 'nixie is stopping or not started' };

// The device keeps its session: another kind of session could make this call.
export const forbidden = { message: 'This kind of session may not do this' };
export const sessionLocked = { message: 'This browser is locked' };

// A call made before a session exists, such as an enrolment.
export const open = oc.errors({ STOPPED: stopped });

// UNAUTHORIZED means the session is missing, revoked or lapsed: sign the owner out. STOPPED means
// the host is stopping: keep the session and retry. A fault answers 500 and keeps the session too.
export const signedIn = open.errors({
  UNAUTHORIZED: { message: 'The session is missing, revoked or lapsed' },
  FORBIDDEN: forbidden,

  // The session goes on. Its page shows the cover, and asks session.current how the lock stands.
  SESSION_LOCKED: sessionLocked,
});
