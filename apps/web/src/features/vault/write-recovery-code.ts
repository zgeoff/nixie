import type { NixieClient } from '../../system/types.ts';
import { askLockTap } from './ask-lock-tap.ts';
import { askPasskey } from './ask-passkey.ts';
import { COPY_TO_COME, RECOVERY_CODE_BYTES } from './constants.ts';
import { createLockCopy } from './create-lock-copy.ts';
import { describeLockClosed } from './describe-lock-closed.ts';
import { LockStepError } from './lock-step-error.ts';
import { openPasskeyCopy } from './open-passkey-copy.ts';
import { pickTapOptions } from './pick-tap-options.ts';
import { readConfirmedCode } from './read-confirmed-code.ts';
import type { ConfirmedCode, LockView, WaitForPress } from './types.ts';
import { writeLockChange } from './write-lock-change.ts';

// Replaces the recovery code with one tap of a passkey that opens your locks, and returns the new one
// to show once.
export async function writeRecoveryCode(
  nixie: NixieClient,
  view: LockView,
  waitForPress: WaitForPress,
): Promise<ConfirmedCode> {
  const input = {
    publicKeyDigest: view.publicKeyDigest,
    replaces: view.recoveryVersion,
    recoveryCopy: COPY_TO_COME,
  };

  const asked = await askLockTap(nixie, {
    kind: 'act',
    operation: 'vault.replace-recovery-copy',
    input,
  });

  const options = pickTapOptions(
    asked,
    asked.tapKey.copies.map((copy) => copy.passkeyID),
  );

  if (options === null) {
    throw new LockStepError(
      'No passkey opens your locked secrets now, so give one a copy with the recovery code first.',
    );
  }

  const answered = await askPasskey(nixie, options, waitForPress);
  const opened = await openPasskeyCopy(asked.passkeys, asked.tapKey, answered);

  if (opened.kind === 'closed') {
    throw new LockStepError(describeLockClosed(opened.why));
  }

  const code = crypto.getRandomValues(new Uint8Array(RECOVERY_CODE_BYTES));

  try {
    const recoveryCopy = await createLockCopy(opened.privateKey, {
      material: code,
      salt: view.salt,
      credentialID: null,
      publicKey: view.publicKey,
    });

    if (recoveryCopy === null) {
      throw new LockStepError(
        'The new copy of the key did not open, so nothing changed. Try again.',
      );
    }

    return await readConfirmedCode(
      nixie,
      writeLockChange(
        nixie,
        'vault.replace-recovery-copy',
        { ...input, recoveryCopy },
        answered.response,
      ),
      { code, recoveryCopy },
    );
  } finally {
    opened.privateKey.fill(0);
    code.fill(0);
  }
}
