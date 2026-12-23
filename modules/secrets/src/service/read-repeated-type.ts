import type { InstalledUse } from '@heynixie/kernel';
import { attachUse, readAttachable } from './attach-use.ts';

// Why the service refuses its uses, or null. Two uses of one name would share their secrets.
export function readRepeatedType(uses: readonly InstalledUse[]): string | null {
  const names = uses.map(
    (installed) => `${installed.feature}/${readAttachable(installed)[attachUse].options.type}`,
  );

  const repeated = names.find((name, index) => names.indexOf(name) !== index);

  return repeated === undefined ? null : `two uses are named ${repeated}; give each its own type`;
}
