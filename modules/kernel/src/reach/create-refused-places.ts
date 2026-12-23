import type { ContactPlace } from '../places/types.ts';
import type { Effect } from '../types.ts';
import type { RefusedPlace } from './types.ts';

// The work a feature does with no action, such as its poll, or a service's renewal in its name.
export interface FeatureWork {
  readonly feature: string;
  readonly work: Effect;
}

export interface RefusedPlaces {
  // The places of one opening of the work. One that this opening doesn't name leaves the list, unless
  // another opening that is still going names it. Call what it returns once the opening is over.
  readonly keepNamed: (by: FeatureWork, places: readonly ContactPlace[]) => () => void;
  readonly add: (by: FeatureWork, place: ContactPlace, reason: string) => void;
  readonly clear: (by: FeatureWork, place: ContactPlace) => void;

  // Oldest first.
  readonly list: () => readonly RefusedPlace[];
}

export interface RefusedPlacesOptions {
  readonly now: () => number;
  readonly scrubText: (text: string) => string;
}

// The places that the rules keep background work from now. Only this process runs that work, so
// memory is enough: the next round after a restart fills it again.
export function createRefusedPlaces(options: RefusedPlacesOptions): RefusedPlaces {
  const going = new Set<ReadonlySet<string>>();
  const refused = new Map<string, { readonly by: FeatureWork; readonly shown: RefusedPlace }>();

  return {
    keepNamed: (by, places) => {
      const named = new Set(places.map((place) => buildKey(by, place)));

      going.add(named);

      const isNamed = (key: string): boolean => [...going].some((keys) => keys.has(key));

      for (const [key, entry] of refused) {
        if (entry.by.feature === by.feature && entry.by.work === by.work && !isNamed(key)) {
          refused.delete(key);
        }
      }

      return () => {
        going.delete(named);
      };
    },
    add: (by, place, reason) => {
      const key = buildKey(by, place);
      const sinceMs = refused.get(key)?.shown.sinceMs ?? options.now();

      refused.set(key, { by, shown: { work: by.work, origin: place.origin, reason, sinceMs } });
    },
    clear: (by, place) => {
      refused.delete(buildKey(by, place));
    },
    list: () =>
      [...refused.values()].map((entry) => ({
        work: entry.shown.work,
        origin: entry.shown.origin,
        sinceMs: entry.shown.sinceMs,
        reason: options.scrubText(entry.shown.reason),
      })),
  };
}

function buildKey(by: FeatureWork, place: ContactPlace): string {
  return JSON.stringify([by.feature, by.work, place.origin, place.within]);
}
