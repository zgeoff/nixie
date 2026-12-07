import type { ContractClient } from '@heynixie/contract';
import { ORPCError } from '@orpc/client';
import { startAssertion } from '../passkey/start-assertion';
import { deriveWrapKey } from './derive-wrap-key';
import { formatRecoveryCode } from './format-recovery-code';
import { LockSetupError } from './lock-setup-error';
import { openLockCopy } from './open-lock-copy';
import { probeLockKeyPair } from './probe-lock-key-pair';
import { probeRecoveryCopy } from './probe-recovery-copy';
import { wrapLockCopy } from './wrap-lock-copy';
import { wrapRecoveryCopy } from './wrap-recovery-copy';

// Makes the vault's lock key pair from one tap, and returns the new recovery code only after the
// vault answered that it stored the setup and a read-back found the code's copy. It returns null,
// with no tap when it can, for a vault that got a lock key pair in the meantime.
export async function writeLockKeySetup(client: ContractClient): Promise<string | null> {
  const binding = { kind: 'locked_answer', op: 'set_up' } as const;

  const current = await client.passkeys.challenge({ for: binding });

  if (current.lock !== undefined && current.lock.publicKey !== null) {
    return null;
  }

  const started = await startAssertion(client, binding);

  const salt = started.prfSalt;

  if (started.lock === undefined || salt === undefined) {
    throw new LockSetupError('no_lock_key');
  }

  if (started.lock.publicKey !== null) {
    return null;
  }

  if (started.prfOutput === undefined) {
    throw new LockSetupError('no_prf');
  }

  const pair = await crypto.subtle.generateKey(
    {
      name: 'RSA-OAEP',
      modulusLength: 3072,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: 'SHA-256',
    },
    true,
    ['encrypt', 'decrypt'],
  );

  const spki = await crypto.subtle.exportKey('spki', pair.publicKey);
  const exported = await crypto.subtle.exportKey('pkcs8', pair.privateKey);

  const publicKey = new Uint8Array(spki).toBase64({ alphabet: 'base64url', omitPadding: true });
  const privateKey = new Uint8Array(exported);

  const output = Uint8Array.fromBase64(started.prfOutput, { alphabet: 'base64url' });
  const code = crypto.getRandomValues(new Uint8Array(32));

  try {
    const credentialID = started.assertion.id;

    const key = await deriveWrapKey(output, salt, 'copy');
    const copy = await wrapLockCopy(privateKey, key, credentialID);
    const opened = await openLockCopy(copy, key, credentialID);
    const isPair = await probeLockKeyPair(opened ?? new Uint8Array(0), publicKey);

    opened?.fill(0);

    if (opened === null || !isPair) {
      throw new LockSetupError('bad_wrap');
    }

    const recoveryCopy = await wrapRecoveryCopy(privateKey, { code, salt, publicKey });

    try {
      await client.vault.setUpPasskey({
        passkey: started.assertion,
        copy,
        publicKey,
        recoveryCopy,
      });
    } catch (error) {
      // a refusal stored nothing; any other failure may have lost only the reply, and a code shows
      // only for a setup that the vault answered
      if (error instanceof ORPCError && error.defined) {
        throw error;
      }

      throw new LockSetupError('setup_unanswered');
    }

    if (!(await probeRecoveryCopy(client, recoveryCopy))) {
      throw new LockSetupError('unconfirmed');
    }

    return formatRecoveryCode(code);
  } finally {
    output.fill(0);
    privateKey.fill(0);
    code.fill(0);
  }
}
