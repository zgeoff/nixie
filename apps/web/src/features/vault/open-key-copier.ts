import type { ContractInputs } from '@heynixie/contract';
import { runRead } from '../../system/act/run-read.ts';
import type { AnsweredPrompt, AskedTap } from '../../system/passkeys/types.ts';
import type { NixieClient } from '../../system/types.ts';
import { createLockCopy } from './create-lock-copy.ts';
import { openPasskeyCopy } from './open-passkey-copy.ts';

type KeyCopy = NonNullable<ContractInputs['session']['finishPasskey']['keyCopy']>;

// Holds the private half of the locks until a new passkey has its own copy.
export interface KeyCopier {
  // null when the new passkey can take no copy as it is made.
  readonly createCopy: (made: AnsweredPrompt) => Promise<KeyCopy | null>;

  // Overwrites the key.
  readonly close: () => void;
}

// Gives a new passkey its own copy of the locks' private half, when the passkey that allows it holds
// one. The tap that allows it opens the copy, so the add takes no more prompts.
export async function openKeyCopier(
  nixie: NixieClient,
  asked: AskedTap,
  answered: AnsweredPrompt,
): Promise<KeyCopier | null> {
  const opened =
    asked.tapKey === undefined
      ? null
      : await openPasskeyCopy(asked.passkeys, asked.tapKey, answered);

  if (opened?.kind !== 'opened') {
    return null;
  }

  const privateKey = opened.privateKey;

  return {
    createCopy: async (made) => {
      // Read now, because a page may be older than the locks that the tap opened.
      const read = await runRead(nixie, 'vault.read-lock', {});

      const view = read.lock;

      // Some browsers give the new passkey's key only at a later tap. The dialog then offers the copy as
      // its next step.
      if (view === null || made.derived === null) {
        return null;
      }

      const copy = await createLockCopy(privateKey, {
        material: made.derived,
        salt: view.salt,
        credentialID: made.credentialID,
        publicKey: view.publicKey,
      });

      return copy === null ? null : { publicKeyDigest: view.publicKeyDigest, copy };
    },
    close: () => {
      privateKey.fill(0);
    },
  };
}
