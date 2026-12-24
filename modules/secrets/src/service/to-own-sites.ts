import { parseSites } from '../binding/parse-sites.ts';
import type { PutSites } from './attach-use.ts';
import type { OwnSites } from './own-sites.ts';
import { parseSignIn } from './parse-sign-in.ts';

// The sites and the sign-in that a put names, or null when it names neither.
export function toOwnSites(asked: PutSites): OwnSites | null {
  if (asked.sites === undefined && asked.signIn === undefined) {
    return null;
  }

  return {
    ...(asked.sites === undefined ? {} : { sites: parseSites(asked.sites) }),
    ...(asked.signIn === undefined ? {} : { signIn: parseSignIn(asked.signIn) }),
  };
}
