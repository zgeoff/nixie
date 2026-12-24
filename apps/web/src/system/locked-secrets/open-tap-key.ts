import type { AnsweredPrompt } from '../passkeys/types.ts';
import { openSealedKey } from './cipher/open-sealed-key.ts';
import { openPasskeyCopy } from './open-passkey-copy.ts';
import type { AskedTap, LockClosed } from './types.ts';

export type TapKeyEnd =
  | { readonly kind: 'opened'; readonly key: { readonly lockID: string; readonly key: string } }

  // the act opens nothing locked
  | { readonly kind: 'none' }
  | LockClosed;

// The key of the one lock that an act opens, to send beside its tap.
export async function openTapKey(asked: AskedTap, answered: AnsweredPrompt): Promise<TapKeyEnd> {
  const lock = asked.lock;

  if (lock === null || lock.opens === null) {
    return { kind: 'none' };
  }

  const opened = await openPasskeyCopy(asked.passkeys, lock, answered);

  if (opened.kind === 'lock-closed') {
    return opened;
  }

  try {
    const key = await openSealedKey(lock.opens.sealedKey, opened.privateKey);

    return key === null
      ? { kind: 'lock-closed', why: 'bad-copy' }
      : { kind: 'opened', key: { lockID: lock.opens.lockID, key } };
  } finally {
    opened.privateKey.fill(0);
  }
}
