import { z } from 'zod';
import { authenticationResponseSchema } from './authentication-response-schema';
import { noPasskeyError } from './no-passkey-error';
import { passkeyFailedError } from './passkey-failed-error';
import { requestOptionsSchema } from './request-options-schema';
import { signedIn } from './signed-in';

const generation = z.int().nonnegative();
const idleMs = z.int().min(60_000).max(86_400_000).nullable();

const state = z.object({
  sessionID: z.uuid(),
  generation,
  locked: z.boolean(),
  idleMs,
  idleUntilMs: z.int().nullable(),
  serverNowMs: z.int(),
  hasPasskey: z.boolean(),
});

const change = signedIn.errors({
  LOCK_CHANGED: { message: 'Check the current client lock and try again' },
});

const proof = { generation, assertion: authenticationResponseSchema };

export const clientLockContract = {
  lockState: signedIn.output(state),
  lock: signedIn.errors(noPasskeyError).input(z.object({})).output(state),
  activity: change.input(z.object({ generation })).output(state),
  lockChallenge: change
    .errors(noPasskeyError)
    .input(z.object({ generation, idleMs: idleMs.optional() }))
    .output(requestOptionsSchema),
  configureLock: change
    .errors(passkeyFailedError)
    .input(z.object({ ...proof, idleMs }))
    .output(state),
  unlock: change.errors(passkeyFailedError).input(z.object(proof)).output(state),
};
