import type { InstalledUse } from '@heynixie/kernel';
import { attachUse, readAttachable } from './attach-use.ts';

// Why the service refuses its uses, or null. Only the feature that the distribution wired as the key
// holder may seal its secrets, because nobody else could open them again.
export function readSealableRefusal(
  uses: readonly InstalledUse[],
  keyHolder: string | null,
): string | null {
  const other = uses.find(
    (installed) =>
      readAttachable(installed)[attachUse].isSealable === true && installed.feature !== keyHolder,
  );

  return other === undefined
    ? null
    : `${other.feature} seals its secrets, and it is not the feature that holds the keys`;
}
