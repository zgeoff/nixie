import type { Sites } from '../types.ts';
import type { SecretOptions } from './attach-use.ts';
import { isReleaseMatch } from './is-release-match.ts';
import type { SitesRead } from './own-sites.ts';

// The sites a kept secret goes to: the release's one entry for the hosts of its own, else its own,
// else its feature's, and none once its own are lost.
export function pickSites(
  own: SitesRead | undefined,
  options: Pick<SecretOptions, 'releaseSites' | 'sites'> | undefined,
): Sites | null {
  if (own?.kind === 'lost') {
    return null;
  }

  const kept = own?.kind === 'own' ? own.sites : undefined;

  if (kept === undefined) {
    return options?.sites ?? null;
  }

  const matches = options?.releaseSites?.filter((release) => isReleaseMatch(release, kept)) ?? [];
  const [match, ...others] = matches;

  // Nothing tells which of two entries for one host is the secret's, so it keeps its own.
  return match !== undefined && others.length === 0 ? match : kept;
}
