import type { ContractClient } from '@heynixie/contract';
import { ORPCError } from '@orpc/client';
import { startAssertion } from '../passkey/start-assertion';
import { formatRecoveryCode } from './format-recovery-code';
import { LockSetupError } from './lock-setup-error';
import { openPasskeyCopy } from './open-passkey-copy';
import { probeRecoveryCopy } from './probe-recovery-copy';
import { wrapRecoveryCopy } from './wrap-recovery-copy';

// Replaces the vault's recovery code, from one tap of a passkey that holds a lock copy. It returns
// the new code as text, to show once, only after the vault answered that it stored the code's copy
// and a read-back found it. The private key and the code's bytes are overwritten on return.
export async function writeRecoveryCode(client: ContractClient): Promise<string> {
  const started = await startAssertion(client, { kind: 'locked_answer', op: 'recovery_code' });

  const lock = started.lock;
  const salt = started.prfSalt;

  if (lock === undefined || lock.publicKey === null || salt === undefined) {
    throw new LockSetupError('no_lock_key');
  }

  const privateKey = await openPasskeyCopy(lock, {
    credentialID: started.assertion.id,
    prfOutput: started.prfOutput,
    salt,
  });

  const code = crypto.getRandomValues(new Uint8Array(32));

  try {
    const recoveryCopy = await wrapRecoveryCopy(privateKey, {
      code,
      salt,
      publicKey: lock.publicKey,
    });

    try {
      await client.vault.replaceRecoveryCode({ passkey: started.assertion, recoveryCopy });
    } catch (error) {
      // a refusal stored nothing; any other failure may have lost only the reply, and a code shows
      // only for a replacement that the vault answered
      if (error instanceof ORPCError && error.defined) {
        throw error;
      }

      throw new LockSetupError('unconfirmed');
    }

    if (!(await probeRecoveryCopy(client, recoveryCopy))) {
      throw new LockSetupError('unconfirmed');
    }

    return formatRecoveryCode(code);
  } finally {
    privateKey.fill(0);
    code.fill(0);
  }
}
