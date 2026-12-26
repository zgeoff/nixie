import type { PayloadOpened } from '@heynixie/kernel';

type LockPart = 'publicKey' | 'salt' | 'copy' | 'sealedKey';

// One text that a lock's event seals, or null when it is erased, damaged or not there.
export function findLockPart(opened: PayloadOpened | undefined, part: LockPart): string | null {
  const text = opened?.kind === 'present' ? opened.payload[part] : null;

  return typeof text === 'string' ? text : null;
}
