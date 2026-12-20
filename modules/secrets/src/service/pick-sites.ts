import type { Sites } from './attach-use.ts';
import type { SitesRead } from './own-sites.ts';

// The sites a kept secret goes to: its own, else its feature's, and none once its own are lost.
export function pickSites(own: SitesRead | undefined, fallback: Sites | undefined): Sites | null {
  if (own?.kind === 'lost') {
    return null;
  }

  return (own?.kind === 'own' ? own.sites : undefined) ?? fallback ?? null;
}
