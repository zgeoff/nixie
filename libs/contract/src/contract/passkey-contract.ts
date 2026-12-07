import { z } from 'zod';
import { authenticationResponseSchema } from './authentication-response-schema';
import { challengeForSchema } from './challenge-for-schema';
import { creationOptionsSchema } from './creation-options-schema';
import { featureOffErrors } from './feature-off-errors';
import { lockCopySchema } from './lock-copy-schema';
import { lockPublicKeySchema } from './lock-public-key-schema';
import { noPasskeyError } from './no-passkey-error';
import { passkeyFailedError } from './passkey-failed-error';
import { passkeyNeededError } from './passkey-needed-error';
import { registrationResponseSchema } from './registration-response-schema';
import { requestOptionsSchema } from './request-options-schema';
import { reusedIDErrors } from './reused-id-errors';
import { sealedEntryKeySchema } from './sealed-entry-key-schema';
import { signedIn } from './signed-in';

const clientActionIDSchema = z.uuid();

const listedPasskeySchema = z.object({
  passkeyID: z.string(),
  label: z.string(),
  synced: z.boolean(),
  authorizedBy: z.string(),
  registeredAt: z.date(),
  lastUsedAt: z.date().nullable(),
  revokedAt: z.date().nullable(),

  // whether the passkey holds a copy of the vault's lock private key
  hasLockCopy: z.boolean(),
});

// What the web client needs to open the lock private key after a tap. Each field is ciphertext or a
// public key, so it travels before the tap.
const heldLockCopySchema = z.object({ credentialID: z.string(), wrapped: lockCopySchema });

const lockChallengeSchema = z.object({
  // null while the vault has no lock key pair
  publicKey: lockPublicKeySchema.nullable(),

  // the lock copy of each live passkey that holds one
  copies: z.array(heldLockCopySchema),

  // the lock private key wrapped under the recovery code, which only a set_up challenge carries;
  // null while the vault has no lock key pair
  recoveryCopy: lockCopySchema.nullable().optional(),

  // the entry key sealed to the lock public key, which only a challenge that opens such an entry
  // carries
  entryKey: sealedEntryKeySchema.optional(),
});

const registrationErrors = {
  ...passkeyFailedError,
  TOO_MANY_PASSKEYS: { message: 'Ten passkeys are live already', status: 409 },
  ORIGIN_UNSUPPORTED: {
    message: 'A passkey needs an https origin with a domain name',
    status: 400,
  },
  ORIGIN_CHANGED: { message: 'Live passkeys hold another origin', status: 409 },
};

export const passkeyContract = {
  // A challenge for a change in a feature that is off answers FEATURE_OFF.
  challenge: signedIn
    .errors(featureOffErrors)
    .errors(noPasskeyError)
    .input(z.object({ for: challengeForSchema }))
    .output(
      z.object({
        options: requestOptionsSchema,

        // The PRF input of a check whose tap opens a secret: an entry's own salt for an entry that
        // is not sealed to the lock public key, and the vault salt for every other such check. A
        // register check carries it while the vault has a lock key pair.
        prfSalt: z.string().optional(),

        // present for a check on the lock key pair, for one that opens an entry sealed to the lock
        // public key, and for a register check while the vault has a lock key pair
        lock: lockChallengeSchema.optional(),
      }),
    ),

  window: signedIn
    .errors(featureOffErrors)
    .input(z.object({ for: challengeForSchema }))
    .output(z.object({ isOpen: z.boolean() })),

  registrationOptions: signedIn
    .errors(registrationErrors)
    .errors({
      CODE_REQUIRED: { message: 'A host code is required', status: 403 },
      CODE_INVALID: { message: 'The host code is unknown, used or lapsed', status: 403 },
    })
    .input(
      z.object({
        code: z.string().min(1).max(100).optional(),
        passkey: authenticationResponseSchema.optional(),
      }),
    )
    .output(
      z.object({
        options: creationOptionsSchema,

        // the vault salt, which the web client asks the new passkey for PRF output on; present
        // while the vault has a lock key pair
        prfSalt: z.string().optional(),
      }),
    ),

  register: signedIn
    .errors(reusedIDErrors)
    .errors({
      REGISTRATION_FAILED: {
        message: 'The registration failed',
        status: 400,
        data: z.object({ reason: z.string() }),
      },
      TOO_MANY_PASSKEYS: registrationErrors.TOO_MANY_PASSKEYS,
      ORIGIN_UNSUPPORTED: registrationErrors.ORIGIN_UNSUPPORTED,
    })
    .input(
      z.object({
        clientActionID: clientActionIDSchema,
        response: registrationResponseSchema,
        label: z.string().min(1).max(64).optional(),

        // The lock private key wrapped for the new passkey. The server stores it with the passkey
        // only while the lock public key is the one that the challenge of the allowing tap
        // returned, and adds the passkey without a copy otherwise.
        copy: lockCopySchema.optional(),
      }),
    )
    .output(z.object({ passkeyID: z.string() })),

  list: signedIn.output(z.object({ passkeys: z.array(listedPasskeySchema) })),

  revoke: signedIn
    .errors(reusedIDErrors)
    .errors(passkeyFailedError)
    .errors({
      NOT_FOUND: { message: 'No passkey has this ID', status: 404 },
      PASSKEY_NEEDED: passkeyNeededError,
      PASSKEY_REQUIRED: { message: 'A revoke needs a passkey check', status: 403 },
    })
    .input(
      z.object({
        clientActionID: clientActionIDSchema,
        passkeyID: z.string().min(1).max(200),
        passkey: authenticationResponseSchema.optional(),
      }),
    )
    .output(z.object({ revokedAt: z.date() })),
};
