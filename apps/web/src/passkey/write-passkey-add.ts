import type { ContractClient, ContractInputs, ContractOutputs } from '@heynixie/contract';
import { ORPCError } from '@orpc/client';
import { LockCopyError } from '../lock/lock-copy-error';
import { LockSetupError } from '../lock/lock-setup-error';
import { openPasskeyCopy } from '../lock/open-passkey-copy';
import { wrapPasskeyCopy } from '../lock/wrap-passkey-copy';
import { writePasskeySetup } from '../lock/write-passkey-setup';
import { askRegistration } from './ask-registration';
import { startAssertion } from './start-assertion';
import type { StartedAssertion } from './types';

export interface PasskeyAddInput {
  // a host code, or null to allow the new passkey with a live one
  readonly code: string | null;
  readonly label: string;
}

export interface AddedPasskey {
  readonly passkeyID: string;
  readonly credentialID: string;

  // true when the new passkey returned no PRF output while it was made or at the tap after, so it
  // can never open a lock copy
  readonly isPRFMissing: boolean;

  // What the add knows of the new passkey's lock copy: 'not_needed' while the vault has no lock key
  // pair, 'missing' when the add neither sent a copy nor set one up, 'set_up' when the tap after
  // the add stored one, and 'sent' when the registration carried one, which the server can drop.
  readonly copy: 'not_needed' | 'missing' | 'set_up' | 'sent';
}

// Adds one passkey: a host code or a live passkey allows it, then the browser's prompt makes it.
// The allowing tap also opens the lock private key, which gives the new passkey its lock copy: with
// the registration, or after one more tap. The private key is overwritten when the add ends.
export async function writePasskeyAdd(
  client: ContractClient,
  input: PasskeyAddInput,
): Promise<AddedPasskey> {
  const allowed = input.code === null ? await startAssertion(client, { kind: 'register' }) : null;
  const privateKey = allowed === null ? null : await openAllowerCopy(allowed);

  try {
    const code = input.code === null ? {} : { code: input.code };
    const allowance = allowed === null ? code : { passkey: allowed.assertion };

    const issued = await client.passkeys.registrationOptions(allowance);

    const salt = issued.prfSalt;

    const started = await askRegistration(issued.options, salt);

    const credentialID = started.registration.id;

    const copy = await wrapNewCopy(privateKey, {
      credentialID,
      prfOutput: started.prfOutput,
      salt,
      publicKey: allowed?.lock?.publicKey ?? null,
    });

    const label = input.label.trim();

    const registered = await writeNewPasskey(client, {
      clientActionID: crypto.randomUUID(),
      response: started.registration,
      ...(label === '' ? {} : { label }),
      ...(copy === null ? {} : { copy }),
    });

    const later =
      privateKey !== null && salt !== undefined && started.prfOutput === undefined
        ? await writeLaterCopy(client, credentialID, privateKey)
        : 'not_asked';

    return {
      passkeyID: registered.passkeyID,
      credentialID,
      isPRFMissing: later === 'no_prf',
      copy: pickCopyState({ hasLockKey: salt !== undefined, isSent: copy !== null, later }),
    };
  } finally {
    privateKey?.fill(0);
  }
}

// The lock private key from the allowing passkey's own copy, or null when the challenge carried no
// lock key pair or that passkey cannot open one. The new passkey is then added without a copy.
async function openAllowerCopy(allowed: StartedAssertion): Promise<Uint8Array<ArrayBuffer> | null> {
  if (allowed.lock === undefined) {
    return null;
  }

  try {
    return await openPasskeyCopy(allowed.lock, {
      credentialID: allowed.assertion.id,
      prfOutput: allowed.prfOutput,
      salt: allowed.prfSalt,
    });
  } catch (error) {
    if (error instanceof LockCopyError) {
      return null;
    }

    throw error;
  }
}

interface NewHolder {
  readonly credentialID: string;
  readonly prfOutput: string | undefined;
  readonly salt: string | undefined;
  readonly publicKey: string | null;
}

// The new passkey's copy, or null when the add holds no private key, the vault no lock key pair, or
// the prompt that made the passkey returned no PRF output. The browser has made the passkey by now,
// so a wrap that throws gives null too, and the passkey is registered without a copy.
async function wrapNewCopy(
  privateKey: Uint8Array<ArrayBuffer> | null,
  holder: NewHolder,
): Promise<string | null> {
  if (
    privateKey === null ||
    holder.publicKey === null ||
    holder.salt === undefined ||
    holder.prfOutput === undefined
  ) {
    return null;
  }

  try {
    return await wrapPasskeyCopy(privateKey, {
      credentialID: holder.credentialID,
      prfOutput: holder.prfOutput,
      salt: holder.salt,
      publicKey: holder.publicKey,
    });
  } catch {
    return null;
  }
}

// The browser has made the passkey by now, so a registration that the host did not refuse is sent
// once more. Both sends carry one action ID, so the host adds the passkey once.
async function writeNewPasskey(
  client: ContractClient,
  registration: ContractInputs['passkeys']['register'],
): Promise<ContractOutputs['passkeys']['register']> {
  try {
    return await client.passkeys.register(registration);
  } catch (error) {
    if (error instanceof ORPCError && error.defined) {
      throw error;
    }

    return client.passkeys.register(registration);
  }
}

type LaterCopy = 'set_up' | 'no_prf' | 'left';

// One more tap of the new passkey, which returns the PRF output that the prompt that made it did
// not. The passkey is added by now, so a tap that is cancelled or refused leaves it without a copy,
// and only a tap that returns no PRF output says that it can never hold one.
async function writeLaterCopy(
  client: ContractClient,
  credentialID: string,
  privateKey: Uint8Array<ArrayBuffer>,
): Promise<LaterCopy> {
  try {
    await writePasskeySetup(client, credentialID, { kind: 'held', privateKey });

    return 'set_up';
  } catch (error) {
    return error instanceof LockSetupError && error.reason === 'no_prf' ? 'no_prf' : 'left';
  }
}

interface CopyFacts {
  readonly hasLockKey: boolean;

  // true when the registration carried a copy
  readonly isSent: boolean;
  readonly later: LaterCopy | 'not_asked';
}

function pickCopyState(facts: CopyFacts): AddedPasskey['copy'] {
  if (!facts.hasLockKey) {
    return 'not_needed';
  }

  if (facts.later === 'set_up') {
    return 'set_up';
  }

  return facts.isSent ? 'sent' : 'missing';
}
