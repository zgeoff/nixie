import { FINISH_PATH } from './constants.ts';
import { parseSignInReturn } from './parse-sign-in-return.ts';
import type { BrowserSignInReturn } from './types.ts';

// The address that the browser shows.
export interface PageAddress {
  readonly pathname: string;
  readonly hash: string;

  // Shows another path in its place, with no new entry in the history.
  readonly replace: (path: string) => void;
}

// Reads the return out of the page's address, and clears it there, so the history keeps no code.
export function takeSignInReturn(address: PageAddress): BrowserSignInReturn {
  if (address.pathname !== FINISH_PATH) {
    return null;
  }

  const fragment = address.hash;
  const returned = parseSignInReturn(fragment);

  address.replace(FINISH_PATH);

  return returned === null && fragment !== '' && fragment !== '#' ? 'incomplete' : returned;
}
