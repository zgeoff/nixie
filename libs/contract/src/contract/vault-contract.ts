import { z } from 'zod';
import { authenticationResponseSchema } from './authentication-response-schema';
import { entryKeySchema } from './entry-key-schema';
import { featureOffErrors } from './feature-off-errors';
import { forgetBackupSchema } from './forget-backup-schema';
import { lockCopySchema } from './lock-copy-schema';
import { lockPublicKeySchema } from './lock-public-key-schema';
import { noPasskeyError } from './no-passkey-error';
import { passkeyFailedError } from './passkey-failed-error';
import { passkeyRequiredError } from './passkey-required-error';
import { prfUnlockSchema } from './prf-unlock-schema';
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

// What a call on a locked entry needs besides the account: the passkey tap, and what opens the
// secret. That is `entryKey` for an entry sealed to the lock public key, and `prf`, the PRF output
// of the tap, for an entry locked for its own passkeys. A refusal changes nothing.
const lockedErrors = {
  ACCOUNT_NOT_FOUND: { message: 'No entry has this ID', status: 404 },
  ACCOUNT_FORGOTTEN: { message: 'This entry was forgotten', status: 409 },
  NO_PRF: {
    message: 'The passkey returned no PRF output, so it cannot lock or open an entry',
    status: 409,
  },
  PRF_MISMATCH: { message: 'The PRF output is not from the passkey that answered', status: 400 },
  NO_COPY: { message: 'This passkey holds no copy', status: 403 },
} as const;

// A call that opens a locked entry refuses with it when the key fails to open the entry's secret, or
// when the call brings the wrong one of `entryKey` and `prf` for the entry
const keyMismatch = { message: 'This key does not open the entry', status: 403 } as const;

// What a call on the vault's lock key pair refuses with. A refusal changes nothing.
const lockKeyErrors = {
  NO_LOCK_KEY: { message: 'The vault has no lock key pair yet', status: 409 },
  LOCK_KEY_EXISTS: { message: 'The vault has a lock key pair already', status: 409 },
  LAST_COPY: { message: 'This copy is the only one that opens the vault', status: 409 },
} as const;

// A call on the lock key pair always takes a tap, which no passkey window covers
const lockKeyProcedure = vaultProcedure
  .errors(noPasskeyError)
  .errors(passkeyFailedError)
  .errors(passkeyRequiredError);

const prfSchema = prfUnlockSchema.optional();
const entryKeyInputSchema = entryKeySchema.optional();

const updateInputSchema = vaultUpdateFieldsSchema.and(
  z.object({ passkey: passkeySchema, prf: prfSchema, entryKey: entryKeyInputSchema }),
);

const lockedProcedure = vaultProcedure
  .errors(noPasskeyError)
  .errors(passkeyFailedError)
  .errors(passkeyRequiredError)
  .errors(lockedErrors);

const accountNotFound = { message: 'No entry has this ID', status: 404 } as const;
const accountForgotten = { message: 'This entry was forgotten', status: 409 } as const;
const unknownGroup = { message: 'No group has this name', status: 404 } as const;

// a password entry reveals its password, and a card entry its number, expiry and code
const revealedSchema = z.union([
  z.object({ password: z.string() }),
  z.object({ number: z.string(), expiry: z.string(), code: z.string() }),
]);

const wrongKind = {
  message: 'An entry of this kind has no such field',
  status: 409,
} as const;

const badBudget = {
  message: 'The monthly budget is not an amount above 0, such as 65.00',
  status: 400,
} as const;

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

  // a card's billing currency, null for any other entry or a card with none
  currency: z.string().nullable(),
  frameOrigins: z.array(z.string()),

  // a card's monthly budget in US dollars, such as 65.00; null for any other entry
  monthlyBudget: z.string().nullable(),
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
      BAD_BUDGET: badBudget,
    })
    .input(vaultAddFieldsSchema.and(z.object({ passkey: passkeySchema })))
    .output(z.object({ account: z.string() })),

  update: vaultWrite
    .errors({
      ACCOUNT_NOT_FOUND: accountNotFound,
      ACCOUNT_FORGOTTEN: accountForgotten,
      UNKNOWN_GROUP: unknownGroup,
      WRONG_KIND: wrongKind,
      BAD_BUDGET: badBudget,
    })
    .errors({ NO_PRF: lockedErrors.NO_PRF, PRF_MISMATCH: lockedErrors.PRF_MISMATCH })
    .errors({ NO_COPY: lockedErrors.NO_COPY, KEY_MISMATCH: keyMismatch })
    .input(updateInputSchema)
    .output(z.object({})),

  forget: vaultWrite
    .errors({ ACCOUNT_NOT_FOUND: accountNotFound })
    .input(z.object({ account: vaultAccountSchema, passkey: passkeySchema }))
    .output(z.object({ erasure: z.enum(['pending', 'done']) })),

  // The backup state of the keys that the newest lock, unlock or removed copy destroyed; null while
  // no key was destroyed
  list: vaultProcedure.output(
    z.object({ entries: z.array(listedEntrySchema), backup: forgetBackupSchema.nullable() }),
  ),

  // Reveals the secret to a signed-in client after a fresh passkey tap, which no window covers. A
  // forgotten entry reveals `[secret removed]`.
  reveal: vaultProcedure
    .errors(noPasskeyError)
    .errors(passkeyFailedError)
    .errors(passkeyRequiredError)
    .errors({ ACCOUNT_NOT_FOUND: accountNotFound })
    .errors({
      NO_PRF: lockedErrors.NO_PRF,
      PRF_MISMATCH: lockedErrors.PRF_MISMATCH,
      NO_COPY: lockedErrors.NO_COPY,
      KEY_MISMATCH: keyMismatch,
    })
    .input(
      z.object({
        account: vaultAccountSchema,
        passkey: passkeySchema,
        prf: prfSchema,
        entryKey: entryKeyInputSchema,
      }),
    )
    .output(revealedSchema),

  // Locks an entry so that only the answering passkey's PRF output opens its secret. The backup
  // state is the state of the destroyed old key.
  lock: lockedProcedure
    .errors({ ALREADY_LOCKED: { message: 'This entry is locked already', status: 409 } })
    .input(
      z.object({
        account: vaultAccountSchema,
        passkey: passkeySchema,
        prf: prfSchema,
      }),
    )
    .output(z.object({ backup: forgetBackupSchema })),

  // Adds a passkey that opens a locked entry: a tap from a passkey that holds a copy, and a tap
  // from the passkey to add. Nothing changes unless both verify.
  addLockPasskey: lockedProcedure
    .errors({
      NOT_LOCKED: { message: 'This entry is not locked', status: 409 },
      ALREADY_COPY: { message: 'This passkey holds a copy already', status: 409 },
    })
    .input(
      z.object({
        account: vaultAccountSchema,
        passkey: passkeySchema,
        prf: prfSchema,
        newPasskey: passkeySchema,
        newPRF: prfSchema,
      }),
    )
    .output(z.object({})),

  // Stores the answering passkey's copy of the lock private key, which the web client wrapped. The
  // call that makes the lock key pair also brings the public key and the recovery copy. A second
  // setup of a passkey replaces its copy.
  setUpPasskey: lockKeyProcedure
    .errors(lockKeyErrors)
    .input(
      z
        .object({
          passkey: authenticationResponseSchema,
          copy: lockCopySchema,
          publicKey: lockPublicKeySchema.optional(),
          recoveryCopy: lockCopySchema.optional(),
        })
        .refine((input) => (input.publicKey === undefined) === (input.recoveryCopy === undefined), {
          message: 'A public key and a recovery copy come together',
        }),
    )
    .output(z.object({})),

  // Replaces the recovery copy with one that the web client wrapped under a new recovery code,
  // after a tap from a passkey that holds a lock copy
  replaceRecoveryCode: lockKeyProcedure
    .errors({
      NO_LOCK_KEY: lockKeyErrors.NO_LOCK_KEY,
      LOCK_KEY_EXISTS: lockKeyErrors.LOCK_KEY_EXISTS,
      NO_COPY: lockedErrors.NO_COPY,
    })
    .input(z.object({ passkey: authenticationResponseSchema, recoveryCopy: lockCopySchema }))
    .output(z.object({})),

  // Takes the lock off, so the key store holds the secret unwrapped again
  unlock: lockedProcedure
    .errors({
      NOT_LOCKED: { message: 'This entry is not locked', status: 409 },
      KEY_MISMATCH: keyMismatch,
    })
    .input(
      z.object({
        account: vaultAccountSchema,
        passkey: passkeySchema,
        prf: prfSchema,
        entryKey: entryKeyInputSchema,
      }),
    )
    .output(z.object({ backup: forgetBackupSchema })),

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
