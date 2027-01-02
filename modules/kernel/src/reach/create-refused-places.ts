import type { SubjectRef } from '../core-tier/types.ts';
import type { ContactPlace } from '../places/types.ts';
import type { ActionOrigin, Effect } from '../types.ts';
import type { RefusedPlace } from './types.ts';

// The work a feature does with no action, such as its poll, or a service's renewal in its name.
export interface FeatureWork {
  readonly origin?: ActionOrigin;
  readonly feature: string;
  readonly work: Effect;
}

// The places that one opening of the work names.
interface NamedPlaces {
  readonly add: (place: ContactPlace, reason: string) => void;
  readonly clear: (place: ContactPlace) => void;

  // The opening is over. What it was refused still shows, until the work names its places again.
  readonly end: () => void;
}

interface RefusalScope {
  readonly subjects: readonly SubjectRef[];
  readonly stopped: AbortSignal;
}

export interface RefusedPlaces {
  // Starts an opening of the work. A place that an ended one was refused leaves the list, unless this
  // one names it too.
  readonly open: (
    by: FeatureWork,
    places: readonly ContactPlace[],
    scope?: RefusalScope,
  ) => NamedPlaces;

  // After opening all networks of a worker round, forget scopes it no longer declares.
  readonly finishOpening: (by: FeatureWork) => void;

  // Oldest first.
  readonly list: () => readonly RefusedPlace[];
}

export interface RefusedPlacesOptions {
  readonly now: () => number;
  readonly scrubText: (text: string) => string;
}

interface Opening {
  readonly group: string;
  readonly scope: string | undefined;
  readonly stopped: AbortSignal | undefined;
  readonly refused: Map<string, RefusedPlace>;
  isOver: boolean;
}

// The places that the rules keep background work from now. Only this process runs that work, so
// memory is enough: the next round after a restart fills it again.
export function createRefusedPlaces(options: RefusedPlacesOptions): RefusedPlaces {
  const openings = new Set<Opening>();

  // An ended request may never run again once the caller or permission is gone.
  const clearStopped = () => {
    for (const opening of openings) {
      if (opening.stopped?.aborted === true) {
        openings.delete(opening);
      }
    }
  };

  return {
    open: (by, places, scope) => {
      clearStopped();

      if (scope?.stopped.aborted === true) {
        return { add: () => {}, clear: () => {}, end: () => {} };
      }

      const named = new Set(places.map((place) => buildKey(place)));

      const group = buildGroup(by);
      const slot = JSON.stringify(scope?.subjects);

      const opening: Opening = {
        group,
        scope: slot,
        stopped: scope?.stopped,
        refused: new Map(),
        isOver: false,
      };

      for (const past of openings) {
        if (past.isOver && past.group === group && past.scope === slot) {
          openings.delete(past);

          // The rules may give the same answer, and the place has then been refused all along.
          for (const [key, shown] of past.refused) {
            if (named.has(key)) {
              opening.refused.set(key, shown);
            }
          }
        }
      }

      openings.add(opening);

      return {
        add: (place, reason) => {
          const key = buildKey(place);
          const sinceMs = opening.refused.get(key)?.sinceMs ?? options.now();

          opening.refused.set(key, { work: by.work, origin: place.origin, reason, sinceMs });
        },
        clear: (place) => {
          opening.refused.delete(buildKey(place));
        },
        end: () => {
          opening.isOver = true;

          if (opening.refused.size === 0) {
            openings.delete(opening);
          }
        },
      };
    },
    finishOpening: (by) => {
      const group = buildGroup(by);

      for (const opening of openings) {
        if (opening.group === group && opening.isOver) {
          openings.delete(opening);
        }
      }
    },
    list: () => {
      clearStopped();

      const shown = new Map<string, RefusedPlace>();

      // Two openings that go on at once can both be refused one place.
      for (const opening of openings) {
        for (const [key, place] of opening.refused) {
          const whole = JSON.stringify([opening.group, key]);
          const other = shown.get(whole);

          if (other === undefined || place.sinceMs < other.sinceMs) {
            shown.set(whole, { ...place, reason: options.scrubText(place.reason) });
          }
        }
      }

      return [...shown.values()].toSorted((one, two) => one.sinceMs - two.sinceMs);
    },
  };
}

function buildKey(place: ContactPlace): string {
  return JSON.stringify([place.origin, place.within]);
}

// Keep only the identity in memory after a request ends, never the caller's live capability.
function buildGroup(by: FeatureWork): string {
  return JSON.stringify([by.feature, by.work, by.origin?.actor.id]);
}
