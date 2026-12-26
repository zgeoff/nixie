import type { NixieClient } from '../../system/types.ts';
import { askLockTap } from './ask-lock-tap.ts';
import { askPasskey } from './ask-passkey.ts';
import { COPY_TO_COME } from './constants.ts';
import { createLockCopy } from './create-lock-copy.ts';
import { describeLockClosed } from './describe-lock-closed.ts';
import { LockStepError } from './lock-step-error.ts';
import { openPrivateKey } from './open-private-key.ts';
import { pickTapOptions } from './pick-tap-options.ts';
import type { LockOpener, LockView, WaitForPress } from './types.ts';
import { writeLockChange } from './write-lock-change.ts';

interface NewHolder {
  readonly view: LockView;
  readonly passkeyID: string;
  readonly opener: LockOpener;
}

// Lets one more passkey open your locks, with a passkey that already does or with the recovery code,
// and then a tap of the passkey itself.
export async function writePasskeyCopy(
  nixie: NixieClient,
  holder: NewHolder,
  waitForPress: WaitForPress,
): Promise<void> {
  const view = holder.view;

  const input = {
    publicKeyDigest: view.publicKeyDigest,
    passkeyID: holder.passkeyID,
    copy: COPY_TO_COME,
  };

  const asked = await askLockTap(nixie, {
    kind: 'act',
    operation: 'vault.add-lock-copy',
    input,
  });

  const options = pickTapOptions(asked, [holder.passkeyID]);

  if (options === null) {
    throw new LockStepError('That passkey belongs to another address, so nothing changed.');
  }

  const privateKey = await openPrivateKey({ nixie, view, asked, waitForPress }, holder.opener);

  try {
    const answered = await askPasskey(nixie, options, waitForPress);

    if (answered.derived === null) {
      throw new LockStepError(describeLockClosed('no-key'));
    }

    const copy = await createLockCopy(privateKey, {
      material: answered.derived,
      salt: view.salt,
      credentialID: answered.credentialID,
      publicKey: view.publicKey,
    });

    if (copy === null) {
      throw new LockStepError(
        'The new copy of the key did not open, so nothing changed. Try again.',
      );
    }

    await writeLockChange(nixie, 'vault.add-lock-copy', { ...input, copy }, answered.response);
  } finally {
    privateKey.fill(0);
  }
}
