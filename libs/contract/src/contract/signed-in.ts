import { oc } from '@orpc/contract';

const stopped = { message: 'nixie is stopping or not started' };

// A call made before a session exists, such as an enrolment.
export const open = oc.errors({ STOPPED: stopped });

// UNAUTHORIZED means the session is missing, revoked or lapsed: sign the owner out. STOPPED means
// the host is stopping: keep the session and retry. A fault answers 500 and keeps the session too.
export const signedIn = open.errors({
  UNAUTHORIZED: { message: 'The session is missing, revoked or lapsed' },
});
