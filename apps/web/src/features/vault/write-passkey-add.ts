import { runRead } from '../../system/act/run-read.ts';
import { describePasskeyRefusal } from '../../system/passkeys/describe-passkey-refusal.ts';
import type { NixieClient } from '../../system/types.ts';
import { askPasskey } from './ask-passkey.ts';
import { createLockCopy } from './create-lock-copy.ts';
import { LockStepError } from './lock-step-error.ts';
import { openPasskeyCopy } from './open-passkey-copy.ts';
import type { KeyBytes, LockView, WaitForPress } from './types.ts';

// Adds a passkey that one you have allows, in 2 prompts. The first also opens the private half when
// that passkey holds a copy, so the new one gets its own copy as nixie stores it.
export async function writePasskeyAdd(
  nixie: NixieClient,
  waitForPress: WaitForPress,
): Promise<void> {
  const session = nixie.client.session;

  const asked = await session.askTap({ purpose: { kind: 'add-passkey' } });

  if (asked.kind !== 'asked') {
    throw new LockStepError('nixie holds no passkey that could allow another. Add one first.');
  }

  const allowed = await askPasskey(nixie, asked.options, waitForPress);

  const opened =
    asked.tapKey === undefined
      ? null
      : await openPasskeyCopy(asked.passkeys, asked.tapKey, allowed);

  const privateKey = opened?.kind === 'opened' ? opened.privateKey : null;

  try {
    const begun = await session.beginPasskey({
      by: { kind: 'tap', evidence: allowed.response },
      endsOthers: false,
    });

    if (begun.kind === 'refused') {
      throw new LockStepError(describePasskeyRefusal(begun.why));
    }

    let made = await nixie.passkeys.prompts.makePasskey(begun.options);

    while (made.kind === 'needs-press') {
      await waitForPress();

      made = await nixie.passkeys.prompts.makePasskey(begun.options);
    }

    if (made.kind !== 'answered') {
      const sentence =
        made.kind === 'cancelled'
          ? 'No passkey was added.'
          : 'This browser could not make a passkey here, so nothing was added.';

      throw new LockStepError(sentence);
    }

    // Read now, because a page may be older than the locks that the first prompt opened.
    const read = privateKey === null ? null : await runRead(nixie, 'vault.read-lock', {});
    const view = read?.lock ?? null;

    const copy = await createNewCopy(privateKey, view, made.credentialID, made.derived);

    const added = await session.finishPasskey({
      clientActionID: crypto.randomUUID(),
      response: made.response,
      label: null,
      ...(copy === null || view === null
        ? {}
        : { keyCopy: { publicKeyDigest: view.publicKeyDigest, copy } }),
    });

    if (added.kind === 'refused') {
      throw new LockStepError(describePasskeyRefusal(added.why));
    }
  } finally {
    privateKey?.fill(0);
  }
}

// null when the passkey that allowed it opens no locks, and when the browser gives the new one's key
// only at a later tap. The page then offers to add the copy.
function createNewCopy(
  privateKey: KeyBytes | null,
  view: LockView | null,
  credentialID: string,
  derived: KeyBytes | null,
): Promise<string | null> {
  return privateKey === null || view === null || derived === null
    ? Promise.resolve(null)
    : createLockCopy(privateKey, {
        material: derived,
        salt: view.salt,
        credentialID,
        publicKey: view.publicKey,
      });
}
