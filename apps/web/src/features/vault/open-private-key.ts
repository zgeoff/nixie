import type { NixieClient } from '../../system/types.ts';
import type { AskedLockTap } from './ask-lock-tap.ts';
import { askPasskey } from './ask-passkey.ts';
import { deriveWrapKey } from './cipher/derive-wrap-key.ts';
import { openLockCopy } from './cipher/open-lock-copy.ts';
import { describeLockClosed } from './describe-lock-closed.ts';
import { LockStepError } from './lock-step-error.ts';
import { openPasskeyCopy } from './open-passkey-copy.ts';
import { pickTapOptions } from './pick-tap-options.ts';
import type { KeyBytes, LockOpener, LockView, WaitForPress } from './types.ts';

interface Opening {
  readonly nixie: NixieClient;
  readonly view: LockView;

  // What nixie asked of a passkey for this change. A tap that only opens the copy stays in this
  // browser, so the options still serve the tap that nixie takes.
  readonly asked: AskedLockTap;
  readonly waitForPress: WaitForPress;
}

// Opens the private half of the locks in this browser. The caller overwrites it when it is done.
export async function openPrivateKey(opening: Opening, opener: LockOpener): Promise<KeyBytes> {
  if (opener.kind === 'recovery-code') {
    const key = await deriveWrapKey(opener.code, opening.view.salt, 'recovery');
    const privateKey = await openLockCopy(opening.view.recoveryCopy, key, 'recovery');

    if (privateKey === null) {
      throw new LockStepError(
        'That recovery code opens nothing here. Check each letter and digit, then try again.',
      );
    }

    return privateKey;
  }

  const options = pickTapOptions(
    opening.asked,
    opening.asked.tapKey.copies.map((copy) => copy.passkeyID),
  );

  if (options === null) {
    throw new LockStepError(
      'No passkey opens your locked secrets now, so use the recovery code instead.',
    );
  }

  const answered = await askPasskey(opening.nixie, options, opening.waitForPress);
  const opened = await openPasskeyCopy(opening.asked.passkeys, opening.asked.tapKey, answered);

  if (opened.kind === 'closed') {
    throw new LockStepError(describeLockClosed(opened.why));
  }

  return opened.privateKey;
}
