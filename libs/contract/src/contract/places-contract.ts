import { z } from 'zod';
import { authenticationResponseSchema } from './authentication-response-schema';
import { noPasskeyError } from './no-passkey-error';
import { passkeyFailedError } from './passkey-failed-error';
import { placeEntrySchema } from './place-entry-schema';
import { reusedIDErrors } from './reused-id-errors';
import { signedIn } from './signed-in';

const clientActionIDSchema = z.uuid();

// the levels a person sets: self marks an address of your own, which no change sets
const placeSettableTrustSchema = z.enum(['blocked', 'known', 'read', 'act']);
const placeKeyFaultSchema = z.enum(['raw_key', 'public_suffix', 'trust_not_allowed', 'key_held']);
const placeIDSchema = z.string().min(1).max(200);

// A change that needs a passkey, or that a browser act tool made, answers with its own error. A
// refusal stores nothing, so a retry with a fresh assertion runs again.
const placeWrite = signedIn
  .errors(reusedIDErrors)
  .errors(noPasskeyError)
  .errors(passkeyFailedError)
  .errors({
    PASSKEY_REQUIRED: { message: 'This change needs a passkey check' },
    BROWSER_ACT: {
      message: 'The assistant is acting in a browser, so the page refuses the change',
    },
    NOT_STARTED: { message: 'The places directory is not ready yet' },
  });

const changeErrors = {
  NOT_FOUND: { message: 'No place has this ID' },
  NOT_ALLOWED: {
    message: 'The place takes no such change',
    data: z.object({
      reason: z.enum(['self_entry', 'key_refused']),
      fault: placeKeyFaultSchema.optional(),
    }),
  },
};

export const placesContract = {
  list: signedIn.output(z.object({ places: z.array(placeEntrySchema) })),

  add: placeWrite
    .errors({
      INVALID_PLACE: { message: 'The text names no place nixie can hold' },
      KEY_REFUSED: {
        message: 'The place key is refused',
        data: z.object({ fault: placeKeyFaultSchema }),
      },
    })
    .input(
      z.object({
        clientActionID: clientActionIDSchema,
        place: z.string().min(1).max(500),
        trust: placeSettableTrustSchema,
        name: z.string().min(1).max(200).optional(),
        passkey: authenticationResponseSchema.optional(),
      }),
    )
    .output(z.object({ placeID: z.string() })),

  change: placeWrite
    .errors(changeErrors)
    .input(
      z.object({
        clientActionID: clientActionIDSchema,
        placeID: placeIDSchema,
        trust: placeSettableTrustSchema.optional(),

        // null clears the name
        name: z.string().min(1).max(200).nullable().optional(),
        passkey: authenticationResponseSchema.optional(),
      }),
    )
    .output(z.object({ placeID: z.string() })),

  remove: placeWrite
    .errors(changeErrors)
    .input(
      z.object({
        clientActionID: clientActionIDSchema,
        placeID: placeIDSchema,
        passkey: authenticationResponseSchema.optional(),
      }),
    )
    .output(z.object({ placeID: z.string() })),
};
