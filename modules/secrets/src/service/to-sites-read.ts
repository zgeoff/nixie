import { UnreadableEventError } from '@heynixie/kernel';
import type { PayloadOpened } from '@heynixie/kernel';
import type { SitesRead } from './own-sites.ts';
import { parseSitesPayload } from './parse-sites-payload.ts';
import { SITES_KINDS } from './sites-projection.ts';

// What a sealed payload says of the sites, or lost when nixie can't open or read it.
export function toSitesRead(opened: PayloadOpened): SitesRead {
  if (opened.kind !== 'present') {
    return { kind: 'lost' };
  }

  try {
    return { kind: 'own', ...parseSitesPayload(SITES_KINDS.changed, opened.payload) };
  } catch (error) {
    if (error instanceof UnreadableEventError) {
      return { kind: 'lost' };
    }

    throw error;
  }
}
