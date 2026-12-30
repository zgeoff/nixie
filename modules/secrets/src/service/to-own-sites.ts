import { parseSites } from '../binding/parse-sites.ts';
import type { PutSites } from './attach-use.ts';
import type { OwnSites } from './own-sites.ts';

// The sites that a put names, or null when it names none.
export function toOwnSites(asked: PutSites): Required<Pick<OwnSites, 'sites'>> | null {
  return asked.sites === undefined ? null : { sites: parseSites(asked.sites) };
}
