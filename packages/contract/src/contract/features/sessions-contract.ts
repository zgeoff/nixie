import { z } from 'zod';
import { called, calledBeforeSignIn } from '../signed-in.ts';

const clientActionIDSchema = z.string().min(1).max(200);

const reusedErrors = {
  CLIENT_ACTION_ID_REUSED: { message: 'This client action ID was used for a different action' },
};

const sessionSchema = z.object({
  sessionID: z.string(),

  // null when the stored name would not open.
  deviceName: z.string().nullable(),
  createdAtMs: z.int(),
  lastUsedAtMs: z.int(),

  // Whether this is the session that asked.
  current: z.boolean(),
});

// Ported from v1's sessions. A session's token comes as the nixie_session cookie or as a bearer
// token; when a call sends both, the bearer token counts. A call with neither answers UNAUTHORIZED.
export const sessionsContract = {
  // A cookie client gets the token in Set-Cookie and never sees it; a bearer client gets it once,
  // here. A retry with the same clientActionID and input answers the same session with a fresh
  // token that replaces the first.
  enrol: calledBeforeSignIn
    .errors(reusedErrors)
    .errors({
      ENROLMENT_CODE_INVALID: { message: 'The enrolment code is unknown, used or lapsed' },
    })
    .input(
      z.object({
        clientActionID: clientActionIDSchema,
        code: z.string().min(1).max(100),
        deviceName: z.string().trim().min(1).max(100),
        tokenDelivery: z.enum(['cookie', 'bearer']),
      }),
    )
    .output(z.object({ sessionID: z.string(), token: z.string().optional() })),

  // A code works once, for 15 minutes. A retry answers a new code that replaces the first and
  // keeps its expiry.
  issueCode: called
    .errors(reusedErrors)
    .input(z.object({ clientActionID: clientActionIDSchema }))
    .output(z.object({ code: z.string(), expiresAtMs: z.int() })),

  list: called.input(z.object({})).output(z.object({ sessions: z.array(sessionSchema) })),

  // Revoking a revoked session, or retrying, answers the first time. Revoking the cookie session
  // that asks also drops its cookie, and a retry of that call answers UNAUTHORIZED, since the session
  // that sent it is gone.
  revoke: called
    .errors(reusedErrors)
    .errors({ SESSION_NOT_FOUND: { message: 'No session has this ID' } })
    .input(
      z.object({ clientActionID: clientActionIDSchema, sessionID: z.string().min(1).max(200) }),
    )
    .output(z.object({ revokedAtMs: z.int() })),

  signOut: called.input(z.object({})).output(z.object({ signedOutAtMs: z.int() })),
};
