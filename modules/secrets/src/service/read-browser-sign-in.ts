import type { InstalledUse } from '@heynixie/kernel';
import { attachUse, readAttachable } from './attach-use.ts';

// Why a service that knows no browser refuses its uses, or null.
export function readBrowserSignIn(uses: readonly InstalledUse[]): string | null {
  const found = uses.find((installed) => readAttachable(installed)[attachUse].hooks !== undefined);

  return found === undefined
    ? null
    : `${found.feature} signs in through your browser; give secrets.create its browsers`;
}
