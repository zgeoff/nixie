import { z } from 'zod';
import { authenticationResponseSchema } from './authentication-response-schema';
import { featureOffErrors } from './feature-off-errors';
import { noPasskeyError } from './no-passkey-error';
import { passkeyFailedError } from './passkey-failed-error';
import { passkeyRequiredError } from './passkey-required-error';
import { signedIn } from './signed-in';
import {
  vaultAccountSchema,
  vaultAddFieldsSchema,
  vaultGroupNameSchema,
  vaultUpdateFieldsSchema,
} from './vault-write-request-schema';

const vaultProcedure = signedIn.errors(featureOffErrors);

// A change in the vault asks for a passkey tap bound to the request, which a tap in the passkey
// window covers. A refusal changes nothing, so a retry with a fresh assertion runs again.
const vaultWrite = vaultProcedure
  .errors(noPasskeyError)
  .errors(passkeyFailedError)
  .errors(passkeyRequiredError);

const passkeySchema = authenticationResponseSchema.optional();
const accountNotFound = { message: 'No entry has this ID', status: 404 } as const;
const accountForgotten = { message: 'This entry was forgotten', status: 409 } as const;
const unknownGroup = { message: 'No group has this name', status: 404 } as const;

const listedEntrySchema = z.object({
  account: z.string(),
  kind: z.enum(['password', 'card']),

  // null for a forgotten entry, whose label key is gone
  label: z.string().nullable(),
  group: z.string(),
  isLocked: z.boolean(),
  isAssistantOwned: z.boolean(),
  origins: z.array(z.string()),
  username: z.string().nullable(),
  state: z.enum(['pending', 'ready', 'forgotten']),
});

const listedGroupSchema = z.object({
  // the short ID that a rule's `vaultGroups` names
  shortID: z.string(),
  name: z.string(),
  isDefault: z.boolean(),
  entries: z.int().nonnegative(),
});

export const vaultContract = {
  add: vaultWrite
    .errors({
      UNKNOWN_GROUP: unknownGroup,
      WALLET_OFF: {
        message: 'A card entry needs the wallet, which is off in this nixie',
        status: 409,
      },
    })
    .input(vaultAddFieldsSchema.and(z.object({ passkey: passkeySchema })))
    .output(z.object({ account: z.string() })),

  update: vaultWrite
    .errors({
      ACCOUNT_NOT_FOUND: accountNotFound,
      ACCOUNT_FORGOTTEN: accountForgotten,
      UNKNOWN_GROUP: unknownGroup,
    })
    .input(vaultUpdateFieldsSchema.and(z.object({ passkey: passkeySchema })))
    .output(z.object({})),

  forget: vaultWrite
    .errors({ ACCOUNT_NOT_FOUND: accountNotFound })
    .input(z.object({ account: vaultAccountSchema, passkey: passkeySchema }))
    .output(z.object({ erasure: z.enum(['pending', 'done']) })),

  list: vaultProcedure.output(z.object({ entries: z.array(listedEntrySchema) })),

  // Reveals the secret to a signed-in client after a fresh passkey tap, which no window covers. A
  // forgotten entry reveals `[secret removed]`.
  reveal: vaultProcedure
    .errors(noPasskeyError)
    .errors(passkeyFailedError)
    .errors(passkeyRequiredError)
    .errors({ ACCOUNT_NOT_FOUND: accountNotFound })
    .input(z.object({ account: vaultAccountSchema, passkey: passkeySchema }))
    .output(z.object({ password: z.string() })),

  groups: {
    list: vaultProcedure.output(z.object({ groups: z.array(listedGroupSchema) })),

    add: vaultWrite
      .errors({ GROUP_EXISTS: { message: 'A group has this name already', status: 409 } })
      .input(z.object({ name: vaultGroupNameSchema, passkey: passkeySchema }))
      .output(z.object({ shortID: z.string() })),

    remove: vaultWrite
      .errors({
        UNKNOWN_GROUP: unknownGroup,
        GROUP_NOT_EMPTY: { message: 'An entry sits in this group', status: 409 },
        GROUP_IS_DEFAULT: { message: 'The default group cannot be removed', status: 409 },
      })
      .input(z.object({ name: vaultGroupNameSchema, passkey: passkeySchema }))
      .output(z.object({})),

    setDefault: vaultWrite
      .errors({ UNKNOWN_GROUP: unknownGroup })
      .input(z.object({ name: vaultGroupNameSchema, passkey: passkeySchema }))
      .output(z.object({})),
  },
};
