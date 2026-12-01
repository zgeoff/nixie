import { z } from 'zod';
import { authenticationResponseSchema } from './authentication-response-schema';
import { noPasskeyError } from './no-passkey-error';
import { passkeyFailedError } from './passkey-failed-error';
import { passkeyRequiredError } from './passkey-required-error';
import { signedIn } from './signed-in';

// A stored model key as the page shows it: which profiles run on it, and which value it holds. The
// value itself never leaves the server.
const modelKeySchema = z.object({
  // the name in the profiles' `stored:<name>` reference
  name: z.string(),
  profiles: z.array(z.string()),

  // the keyed fingerprint of the stored value, or null while none is stored
  fingerprint: z.string().nullable(),
  updatedAt: z.date().nullable(),
});

const routeHealthSchema = z.object({
  route: z.string(),
  provider: z.string(),
  isTripped: z.boolean(),
});

// Each state of a part that may be off or may not answer. No field holds a token or an address.
const gatewayHealthSchema = z.discriminatedUnion('state', [
  z.object({ state: z.literal('off') }),
  z.object({ state: z.literal('unreachable') }),
  z.object({
    state: z.literal('reachable'),
    isLost: z.boolean(),
    routes: z.array(routeHealthSchema),
  }),
]);

const planLoginSchema = z.object({
  route: z.string(),
  status: z.enum(['active', 'failing', 'needs_login']),
  planType: z.string().nullable(),
});

const planLoginsHealthSchema = z.discriminatedUnion('state', [
  z.object({ state: z.literal('off') }),
  z.object({ state: z.literal('unreachable') }),
  z.object({ state: z.literal('read'), logins: z.array(planLoginSchema) }),
]);

const backupHealthSchema = z.discriminatedUnion('state', [
  z.object({ state: z.literal('off') }),
  z.object({
    state: z.literal('on'),

    // when the newest backup that reached the repository arrived, or null when none has
    lastGoodAt: z.date().nullable(),
  }),
]);

const adminHealthSchema = z.object({
  gateway: gatewayHealthSchema,
  planLogins: planLoginsHealthSchema,
  backup: backupHealthSchema,
});

// A change on the page asks for a passkey, as a risky approval does. A refusal changes nothing, so
// a retry with a fresh assertion runs again.
const adminChange = signedIn
  .errors(noPasskeyError)
  .errors(passkeyFailedError)
  .errors(passkeyRequiredError);

export const adminContract = {
  // Reading health asks for nothing.
  readHealth: signedIn.output(adminHealthSchema),

  readModelKeys: signedIn.output(z.object({ keys: z.array(modelKeySchema) })),

  // Adds or replaces the key that profiles name as `stored:<name>`.
  setModelKey: adminChange
    .errors({
      MODEL_KEY_UNKNOWN: { message: 'No model profile names this stored credential', status: 404 },
      NOT_STARTED: { message: 'The credential store is not ready yet', status: 503 },
    })
    .input(
      z.object({
        name: z.string().min(1).max(100),
        key: z.string().min(1).max(4000),
        passkey: authenticationResponseSchema.optional(),
      }),
    )
    .output(z.object({ fingerprint: z.string() })),
};
