import type { NixieClient } from '../../system/types.ts';
import { askLockTap } from './ask-lock-tap.ts';
import { askPasskey } from './ask-passkey.ts';
import { createLockKeyPair } from './cipher/create-lock-key-pair.ts';
import { COPY_TO_COME, RECOVERY_CODE_BYTES } from './constants.ts';
import { createLockCopy } from './create-lock-copy.ts';
import { describeLockClosed } from './describe-lock-closed.ts';
import { LockStepError } from './lock-step-error.ts';
import { pickTapOptions } from './pick-tap-options.ts';
import { readConfirmedCode } from './read-confirmed-code.ts';
import type { ConfirmedCode, WaitForPress } from './types.ts';
import { writeLockChange } from './write-lock-change.ts';

// Sets up locks with one tap of the passkey, and returns the recovery code to show once.
export async function writeLockSetUp(
  nixie: NixieClient,
  passkeyID: string,
  waitForPress: WaitForPress,
): Promise<ConfirmedCode> {
  const pair = await createLockKeyPair();

  const code = crypto.getRandomValues(new Uint8Array(RECOVERY_CODE_BYTES));

  try {
    const input = {
      publicKey: pair.publicKey,
      passkeyID,
      copy: COPY_TO_COME,
      recoveryCopy: COPY_TO_COME,
    };

    const asked = await askLockTap(nixie, {
      kind: 'act',
      operation: 'vault.set-up-lock',
      input,
    });

    const options = pickTapOptions(asked, [passkeyID]);

    if (options === null) {
      throw new LockStepError('That passkey belongs to another address, so nothing changed.');
    }

    const answered = await askPasskey(nixie, options, waitForPress);

    if (answered.derived === null) {
      throw new LockStepError(describeLockClosed('no-key'));
    }

    const holder = { salt: asked.tapKey.salt, publicKey: pair.publicKey };

    const copy = await createLockCopy(pair.privateKey, {
      ...holder,
      material: answered.derived,
      credentialID: answered.credentialID,
    });

    const recoveryCopy = await createLockCopy(pair.privateKey, {
      ...holder,
      material: code,
      credentialID: null,
    });

    if (copy === null || recoveryCopy === null) {
      throw new LockStepError(
        'The new copy of the key did not open, so nothing changed. Try again.',
      );
    }

    return await readConfirmedCode(
      nixie,
      writeLockChange(
        nixie,
        'vault.set-up-lock',
        { ...input, copy, recoveryCopy },
        answered.response,
      ),
      { code, recoveryCopy },
    );
  } finally {
    pair.privateKey.fill(0);
    code.fill(0);
  }
}
