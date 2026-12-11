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

// A change in the vault that takes a passkey tap bound to the request, which a tap in the passkey
// window covers: a forget, and an update that moves an entry to a group that a rule widens. A
// refusal changes nothing, so a retry with a fresh assertion runs again.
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

  // false for a password shorter than the length that nixie can redact; absent for any other entry,
  // including a locked one, whose password nothing opens without a tap
  isGuarded: z.boolean().optional(),

  // what to tell the user when `isGuarded` is false
  warning: z.string().optional(),
});

const listedGroupSchema = z.object({
  // the short ID that a rule's `vaultGroups` names
  shortID: z.string(),
  name: z.string(),
  isDefault: z.boolean(),
  entries: z.int().nonnegative(),
});

export const vaultContract = {
  // Adding an entry takes no tap
  add: vaultProcedure
    .errors({
      UNKNOWN_GROUP: unknownGroup,
      WALLET_OFF: {
        message: 'A card entry needs the wallet, which is off in this nixie',
        status: 409,
      },
    })
    .input(vaultAddFieldsSchema)
    .output(
      z.object({
        account: z.string(),

        // false for a password shorter than the length that nixie can redact, which nixie saves
        // all the same; a client from before this field ignores it
        isGuarded: z.boolean().optional(),

        // what to tell the user when `isGuarded` is false
        warning: z.string().optional(),
      }),
    ),

  update: vaultWrite
    .errors({
      ACCOUNT_NOT_FOUND: accountNotFound,
      ACCOUNT_FORGOTTEN: accountForgotten,
      UNKNOWN_GROUP: unknownGroup,
      WRONG_KIND: wrongKind,
    })
    .errors({ NO_PRF: lockedErrors.NO_PRF, PRF_MISMATCH: lockedErrors.PRF_MISMATCH })
    .errors({ NO_COPY: lockedErrors.NO_COPY, KEY_MISMATCH: keyMismatch })
    .input(updateInputSchema)
    .output(z.object({ isGuarded: z.boolean().optional(), warning: z.string().optional() })),

  // An unlocked entry takes a tap that the passkey window covers, and a locked entry takes a fresh
  // tap bound to it, which no window covers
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

  // Locks an entry with no passkey: the server seals a new entry key to the lock public key, so only
  // a passkey that holds a lock copy opens the secret again. It refuses NO_LOCK_KEY while no live
  // passkey holds a copy. The backup state is the state of the destroyed old key.
  lock: vaultProcedure
    .errors({
      ACCOUNT_NOT_FOUND: accountNotFound,
      ACCOUNT_FORGOTTEN: accountForgotten,
      ALREADY_LOCKED: { message: 'This entry is locked already', status: 409 },
      NO_LOCK_KEY: lockKeyErrors.NO_LOCK_KEY,
    })
    .input(z.object({ account: vaultAccountSchema }))
    .output(z.object({ backup: forgetBackupSchema })),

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

    add: vaultProcedure
      .errors({ GROUP_EXISTS: { message: 'A group has this name already', status: 409 } })
      .input(z.object({ name: vaultGroupNameSchema }))
      .output(z.object({ shortID: z.string() })),

    remove: vaultProcedure
      .errors({
        UNKNOWN_GROUP: unknownGroup,
        GROUP_NOT_EMPTY: { message: 'An entry sits in this group', status: 409 },
        GROUP_IS_DEFAULT: { message: 'The default group cannot be removed', status: 409 },
      })
      .input(z.object({ name: vaultGroupNameSchema }))
      .output(z.object({})),

    setDefault: vaultProcedure
      .errors({ UNKNOWN_GROUP: unknownGroup })
      .input(z.object({ name: vaultGroupNameSchema }))
      .output(z.object({})),
  },
};
