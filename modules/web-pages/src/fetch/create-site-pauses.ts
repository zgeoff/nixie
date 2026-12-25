import type { Clock } from '@heynixie/kernel';
import type { WebSettings } from '../types.ts';

export interface SitePauses {
  // When the site's pause ends, or null when it has none.
  readonly readEndMs: (site: string) => number | null;

  // Pauses the site for as long as it asked, or for the usual time when it named none. It never
  // shortens a pause.
  readonly set: (site: string, retryAfterMs: number | null) => void;

  // Ends every pause, and forgets the names of the sites.
  readonly clear: () => void;
}

// The sites that asked to be left alone for a while. It holds their names in memory alone.
export function createSitePauses(
  clock: Pick<Clock, 'now'>,
  settings: Pick<WebSettings, 'pauseMs' | 'mostPauseMs'>,
): SitePauses {
  const endsAtMs = new Map<string, number>();

  return {
    readEndMs: (site) => {
      const end = endsAtMs.get(site) ?? 0;

      if (end > clock.now()) {
        return end;
      }

      endsAtMs.delete(site);

      return null;
    },
    set: (site, retryAfterMs) => {
      const pauseMs = Math.min(retryAfterMs ?? settings.pauseMs, settings.mostPauseMs);
      const end = clock.now() + pauseMs;

      if (pauseMs > 0) {
        endsAtMs.set(site, Math.max(end, endsAtMs.get(site) ?? end));
      }
    },
    clear: () => {
      endsAtMs.clear();
    },
  };
}
