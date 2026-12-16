import { oc } from '@orpc/contract';
import { z } from 'zod';

const stopped = { message: 'nixie is stopping or not started' };

// UNAUTHORIZED means the session is missing, revoked or lapsed: sign the owner out. STOPPED means
// the host is stopping: keep the session and retry. A fault answers 500 and keeps the session too.
export const signedIn = oc.errors({
  UNAUTHORIZED: { message: 'The session is missing, revoked or lapsed' },
  STOPPED: stopped,
});

const operationRefusals = {
  HELD: {
    message: 'A rule holds this call until the owner approves it',
    data: z.object({ holdID: z.string(), reason: z.string() }),
  },
  DENIED: { message: 'A rule denies this call', data: z.object({ reason: z.string() }) },
  INVALID: { message: 'The input was refused', data: z.object({ issue: z.string() }) },
  STOPPED: stopped,
};

// Every procedure that calls an operation answers the operation's refusals the same way.
export const called = signedIn.errors(operationRefusals);

// The same, for a call made before a session exists, such as an enrolment.
export const calledBeforeSignIn = oc.errors(operationRefusals);
