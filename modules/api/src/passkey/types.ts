import type { ContractInputs } from '@heynixie/contract';
import type { WriteTransaction } from '@heynixie/log/records';
import type { VerifiedRegistrationResponse } from '@simplewebauthn/server';
import type { Kysely } from 'kysely';
import type { Identity } from '../types';
import type { PendingRegistration } from './passkey-state';

// The lock key pair as one challenge returns it. Each value is ciphertext, a salt or a public key.
export interface LockChallenge {
  // the vault salt, as base64url
  readonly prfSalt: string;

  // the lock public key, or null while the vault has none
  readonly publicKey: string | null;

  // the lock copy of each live passkey that holds one
  readonly copies: readonly { readonly credentialID: string; readonly wrapped: string }[];

  // the lock private key wrapped under the recovery code, or null while the vault has none
  readonly recoveryCopy: string | null;

  // The digest of the public key and the key store ID of the recovery copy, which the challenge
  // binds, so a call that answers it stores nothing for a lock key pair that has since changed.
  readonly lockKey: string | null;
  readonly recoveryKeyID: string | null;
}

// What a challenge that opens a vault entry returns, by the entry's account
export interface EntryChallenge {
  // the PRF input of the check: the vault salt for an entry sealed to the lock public key, or the
  // entry's own salt for any other entry
  readonly prfSalt: string;

  // What the web client opens the entry key with, for an entry sealed to the lock public key: the
  // lock public key, the lock copy of each live passkey that holds one, and the sealed entry key.
  // Null for any other entry. Each value is ciphertext or a public key.
  readonly lock: {
    readonly publicKey: string;
    readonly copies: LockChallenge['copies'];
    readonly entryKey: string;
  } | null;
}

// What lets a registration give its new passkey a lock copy
export interface CopyAllowance {
  // the ID of the passkey whose tap allowed the registration
  readonly authorizedBy: string;

  // the digest of the lock public key that the challenge of the allowing tap returned
  readonly boundLockKey: string;
}

// The lock copy that a registration brings for the passkey it adds
export interface RegistrationCopy extends CopyAllowance {
  // the credential that the registration verified
  readonly credentialID: string;

  // the key store ID of the saved copy
  readonly keyID: string;
}

export interface VaultLockReader {
  // what a challenge of a call that opens a vault entry returns, by account
  readonly readEntryChallenge: (account: string) => Promise<EntryChallenge>;

  // makes the vault salt when the vault has none, and writes nothing otherwise
  readonly writeVaultSalt: () => Promise<void>;

  // The lock key pair for a check on it, as one state of the vault, or null before the vault has a
  // salt.
  readonly readLockChallenge: () => Promise<LockChallenge | null>;

  // The vault salt as base64url while the vault has a lock key pair, and null otherwise. It opens
  // no stored value.
  readonly readLockSalt: () => Promise<string | null>;

  // True while the vault's lock public key is the bound one, and the allowing passkey is live and
  // holds a lock copy that the key store still holds.
  readonly probeCopyAllowance: (
    reader: Kysely<unknown>,
    allowance: CopyAllowance,
  ) => Promise<boolean>;

  // Saves a new passkey's lock copy in the key store under a random ID, marked until a registration
  // names it, and returns the ID. It opens a write transaction of its own.
  readonly writeCopyValue: (copy: string) => Promise<string>;

  // Names a saved copy for the new passkey in the registration's transaction, and returns whether it
  // did. On false, remove the saved copy.
  readonly writeRegistrationCopy: (
    tx: WriteTransaction,
    request: RegistrationCopy,
  ) => Promise<boolean>;

  // removes a saved copy that no registration named
  readonly removeCopyValue: (keyID: string) => Promise<void>;
}

export type RegistrationResult =
  | { readonly status: 'registered'; readonly passkeyID: string }
  | { readonly status: 'failed'; readonly reason: string }
  | { readonly status: 'too_many' }
  | { readonly status: 'reused' }
  | { readonly status: 'origin_unsupported' }
  | { readonly status: 'unauthorized' };

export interface RegistrationRequest {
  readonly input: ContractInputs['passkeys']['register'];
  readonly origin: string | undefined;
}

export interface RegistrationAttempt {
  readonly caller: Identity;
  readonly request: RegistrationRequest;
  readonly inputHash: string;
}

// What the checks of one registration found: the result of an earlier call with the same action ID,
// a refusal, or the options and the verified response that let the passkey in
export type RegistrationCheck =
  | { readonly kind: 'answered'; readonly result: RegistrationResult }
  | { readonly kind: 'refused'; readonly result: RegistrationResult }
  | {
      readonly kind: 'allowed';
      readonly pending: PendingRegistration;
      readonly verified: NonNullable<VerifiedRegistrationResponse['registrationInfo']>;
    };
