import type { AnsweredPrompt } from '../passkeys/types.ts';
import { deriveWrapKey } from './cipher/derive-wrap-key.ts';
import { openLockCopy } from './cipher/open-lock-copy.ts';
import type { AskedTap, KeyBytes, LockClosed, LockNeeds } from './types.ts';

export type OpenedCopy = { readonly kind: 'opened'; readonly privateKey: KeyBytes } | LockClosed;

// Opens the private half with the copy of the passkey that answered. The caller overwrites it.
export async function openPasskeyCopy(
  passkeys: AskedTap['passkeys'],
  lock: Pick<LockNeeds, 'copies' | 'salt'>,
  answered: AnsweredPrompt,
): Promise<OpenedCopy> {
  const passkey = passkeys.find((known) => known.credentialID === answered.credentialID);
  const held = lock.copies.find((copy) => copy.passkeyID === passkey?.passkeyID);

  if (held === undefined) {
    return { kind: 'lock-closed', why: 'no-copy' };
  }

  if (answered.derived === null) {
    return { kind: 'lock-closed', why: 'no-key' };
  }

  const key = await deriveWrapKey(answered.derived, lock.salt, 'copy');
  const privateKey = await openLockCopy(held.copy, key, answered.credentialID);

  return privateKey === null
    ? { kind: 'lock-closed', why: 'bad-copy' }
    : { kind: 'opened', privateKey };
}
