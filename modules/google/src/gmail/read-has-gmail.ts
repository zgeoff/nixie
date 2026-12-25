import type { ReadTx } from '@heynixie/kernel';
import { readIsOffered } from '../accounts/read-is-offered.ts';
import type { GoogleScope } from '../types.ts';

// Whether an account that is on lets nixie work in its mail, so the Gmail tools show.
export function readHasGmail(tx: ReadTx<GoogleScope>): Promise<boolean> {
  return readIsOffered(tx, 'gmail');
}
