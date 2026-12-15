import type { ItemUsage, MemoryUsage, RecallCallEntry, RecalledEntry } from './types';

const emptyUsage: ItemUsage = {
  searched: 0,
  pushed: 0,
  lastSurfacedAtMs: null,
  lastRecalledByIDAtMs: null,
  firedTriggers: [],
  lastUnkeyedPushAtMs: null,
};

// A recall call writes its record between its own record and its result, on its own thread. A
// record with a search mode is a search inside a call and a push outside one. A record with none
// is a recall by ID inside an ID call that has a result, and a list or a turn note counts for nothing.
export function collectMemoryUsage(
  entries: readonly RecalledEntry[],
  calls: readonly RecallCallEntry[],
): MemoryUsage {
  const items = new Map<string, ItemUsage>();

  const surfaces = collectSurfaces(entries, calls);

  for (const entry of entries) {
    const surface = surfaces.get(entry);

    if (surface === undefined) {
      continue;
    }

    for (const itemID of new Set(entry.itemIDs)) {
      items.set(
        itemID,
        addSurface(items.get(itemID) ?? emptyUsage, surface, {
          atMs: entry.recordedAtMs,
          triggers: entry.triggers.get(itemID),
        }),
      );
    }
  }

  return { items, earliestAtMs: findEarliestTime(entries) };
}

type Surface = 'search' | 'push' | 'id';

// Overlapping calls can end out of order. Keep the furthest end on each thread, separately for
// all calls and for calls by ID that returned a result.
function collectSurfaces(
  entries: readonly RecalledEntry[],
  calls: readonly RecallCallEntry[],
): ReadonlyMap<RecalledEntry, Surface> {
  const surfaces = new Map<RecalledEntry, Surface>();
  const ends = new Map<string | null, number>();
  const idEnds = new Map<string | null, number>();

  const ordered = calls.toSorted((left, right) => left.sequence - right.sequence);
  let index = 0;

  for (const entry of entries.toSorted((left, right) => left.sequence - right.sequence)) {
    if (entry.isTurnNote) {
      continue;
    }

    let call = ordered[index];

    while (call !== undefined && call.sequence < entry.sequence) {
      const end = call.endSequence ?? Infinity;

      ends.set(call.thread, Math.max(ends.get(call.thread) ?? 0, end));

      if (call.kind === 'ids' && call.hasResult) {
        idEnds.set(call.thread, Math.max(idEnds.get(call.thread) ?? 0, end));
      }

      index += 1;
      call = ordered[index];
    }

    if (entry.hasSearchMode) {
      const surface = entry.sequence < (ends.get(entry.thread) ?? 0) ? 'search' : 'push';

      surfaces.set(entry, surface);
    } else if (entry.sequence < (idEnds.get(entry.thread) ?? 0)) {
      surfaces.set(entry, 'id');
    }
  }

  return surfaces;
}

interface SurfaceMark {
  readonly atMs: number;

  // the trigger keys the record names for the item, undefined when it names none
  readonly triggers: readonly string[] | undefined;
}

function addSurface(usage: ItemUsage, surface: Surface, mark: SurfaceMark): ItemUsage {
  if (surface === 'id') {
    return {
      ...usage,
      lastRecalledByIDAtMs: Math.max(usage.lastRecalledByIDAtMs ?? mark.atMs, mark.atMs),
    };
  }

  const isUnkeyed = surface === 'push' && mark.triggers === undefined;

  return {
    ...usage,
    searched: usage.searched + (surface === 'search' ? 1 : 0),
    pushed: usage.pushed + (surface === 'push' ? 1 : 0),
    lastSurfacedAtMs: Math.max(usage.lastSurfacedAtMs ?? mark.atMs, mark.atMs),
    firedTriggers:
      surface === 'push'
        ? [...new Set([...usage.firedTriggers, ...(mark.triggers ?? [])])]
        : usage.firedTriggers,
    lastUnkeyedPushAtMs: isUnkeyed
      ? Math.max(usage.lastUnkeyedPushAtMs ?? mark.atMs, mark.atMs)
      : usage.lastUnkeyedPushAtMs,
  };
}

function findEarliestTime(entries: readonly RecalledEntry[]): number | null {
  let earliest: number | null = null;

  for (const entry of entries) {
    if (earliest === null || entry.recordedAtMs < earliest) {
      earliest = entry.recordedAtMs;
    }
  }

  return earliest;
}
