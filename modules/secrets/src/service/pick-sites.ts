import type { Sites } from '../types.ts';
import type { SecretOptions } from './attach-use.ts';
import { isReleaseMatch } from './is-release-match.ts';
import type { SitesRead } from './own-sites.ts';

// The sites a kept secret goes to: the release's for the hosts of its own, else its own, else its
// feature's, and none once its own are lost.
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

  return options?.releaseSites?.find((release) => isReleaseMatch(release, kept)) ?? kept;
}
