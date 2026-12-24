import type { AnsweredPrompt, AskedTap } from '../../system/passkeys/types.ts';
import { openSealedKey } from './cipher/open-sealed-key.ts';
import { openPasskeyCopy } from './open-passkey-copy.ts';
import type { LockClosed } from './types.ts';

export type TapKeyEnd =
  | { readonly kind: 'opened'; readonly key: { readonly keyID: string; readonly key: string } }

  // the act opens nothing locked
  | { readonly kind: 'none' }
  | LockClosed;

// The key of the one lock that an act opens, to send beside its tap.
export async function openTapKey(asked: AskedTap, answered: AnsweredPrompt): Promise<TapKeyEnd> {
  const needs = asked.tapKey;

  if (needs?.opens === undefined) {
    return { kind: 'none' };
  }

  const opened = await openPasskeyCopy(asked.passkeys, needs, answered);

  if (opened.kind === 'closed') {
    return opened;
  }

  try {
    const key = await openSealedKey(needs.opens.sealedKey, opened.privateKey);

    return key === null
      ? { kind: 'closed', why: 'bad-copy' }
      : { kind: 'opened', key: { keyID: needs.opens.keyID, key } };
  } finally {
    opened.privateKey.fill(0);
  }
}
