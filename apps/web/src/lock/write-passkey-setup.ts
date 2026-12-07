import type { ContractClient } from '@heynixie/contract';
import { startAssertion } from '../passkey/start-assertion';
import { deriveWrapKey } from './derive-wrap-key';
import { LockCopyError } from './lock-copy-error';
import { LockSetupError } from './lock-setup-error';
import { openLockCopy } from './open-lock-copy';
import { openPasskeyCopy } from './open-passkey-copy';
import { probeLockKeyPair } from './probe-lock-key-pair';
import { wrapLockCopy } from './wrap-lock-copy';

// Where the lock private key comes from: a tap from a passkey that holds a copy, or the 32 bytes of
// the recovery code
export type SetupSource =
  | { readonly kind: 'passkey' }
  | { readonly kind: 'recovery_code'; readonly code: Uint8Array<ArrayBuffer> };

const binding = { kind: 'locked_answer', op: 'set_up' } as const;

// Gives one passkey, named by its credential, its copy of the lock private key. The browser offers
// that passkey alone for the last tap, and a tap from any other sends nothing, so no other
// passkey's copy is replaced. The private key and the PRF output are overwritten on return.
export async function writePasskeySetup(
  client: ContractClient,
  credentialID: string,
  source: SetupSource,
): Promise<void> {
  const held = source.kind === 'passkey' ? await openHolderCopy(client, credentialID) : null;

  try {
    const started = await startAssertion(client, binding, [credentialID]);

    const lock = started.lock;

    if (lock === undefined || lock.publicKey === null || started.prfSalt === undefined) {
      throw new LockSetupError('no_lock_key');
    }

    if (started.assertion.id !== credentialID) {
      throw new LockSetupError('wrong_passkey');
    }

    if (started.prfOutput === undefined) {
      throw new LockSetupError('no_prf');
    }

    const privateKey =
      source.kind === 'recovery_code'
        ? await openRecoveryCopy(lock.recoveryCopy, source.code, started.prfSalt)
        : (held ?? undefined);

    if (privateKey === undefined) {
      throw new LockSetupError('no_lock_key');
    }

    const output = new Uint8Array(32);

    try {
      output.setFromBase64(started.prfOutput, { alphabet: 'base64url' });

      const key = await deriveWrapKey(output, started.prfSalt, 'copy');
      const copy = await wrapLockCopy(privateKey, key, started.assertion.id);
      const opened = await openLockCopy(copy, key, started.assertion.id);
      const isPair = await probeLockKeyPair(opened ?? new Uint8Array(0), lock.publicKey);

      const isSound = opened !== null && isPair;

      opened?.fill(0);

      if (!isSound) {
        throw new LockSetupError('bad_wrap');
      }

      await client.vault.setUpPasskey({ passkey: started.assertion, copy });
    } finally {
      output.fill(0);
      privateKey.fill(0);
    }
  } finally {
    held?.fill(0);
  }
}

// The first tap answers a challenge of its own, and its assertion goes to no call: the tap only
// returns the PRF output that opens the tapping passkey's lock copy. A first tap from the passkey
// to set up stops the setup before the second prompt.
async function openHolderCopy(
  client: ContractClient,
  credentialID: string,
): Promise<Uint8Array<ArrayBuffer>> {
  const started = await startAssertion(client, binding);

  if (started.lock === undefined || started.lock.publicKey === null) {
    throw new LockSetupError('no_lock_key');
  }

  if (started.assertion.id === credentialID) {
    throw new LockSetupError('same_passkey');
  }

  try {
    return await openPasskeyCopy(started.lock, {
      credentialID: started.assertion.id,
      prfOutput: started.prfOutput,
      salt: started.prfSalt,
    });
  } catch (error) {
    if (error instanceof LockCopyError) {
      throw new LockSetupError(`holder_${error.reason}`);
    }

    throw error;
  }
}

async function openRecoveryCopy(
  recoveryCopy: string | null | undefined,
  code: Uint8Array<ArrayBuffer>,
  salt: string,
): Promise<Uint8Array<ArrayBuffer>> {
  if (recoveryCopy === null || recoveryCopy === undefined) {
    throw new LockSetupError('no_lock_key');
  }

  const key = await deriveWrapKey(code, salt, 'recovery');
  const privateKey = await openLockCopy(recoveryCopy, key, 'recovery');

  if (privateKey === null) {
    throw new LockSetupError('bad_code');
  }

  return privateKey;
}
