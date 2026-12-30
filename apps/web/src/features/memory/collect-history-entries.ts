import { reverseValues } from '../../system/utils/reverse-values.ts';
import type { MemoryItem, MemoryStateChange, MemoryVersion } from './types.ts';

export type HistoryEntry =
  | { readonly kind: 'removed'; readonly version: number }
  | {
      readonly kind: 'version';
      readonly version: MemoryVersion;

      // the version it replaced, or null for the first that is left
      readonly before: MemoryVersion | null;
    }
  | { readonly kind: 'state-change'; readonly change: MemoryStateChange };

// The versions of an item and the changes of its state, newest first. A change comes after the version
// it was made on, because the two can share a time.
export function collectHistoryEntries(
  item: Pick<MemoryItem, 'history' | 'stateChanges'>,
): HistoryEntry[] {
  const history = item.history ?? [];
  const changes = item.stateChanges ?? [];

  const versions = new Set(history.map((version) => version.version));

  const orphans = changes.filter((change) => !versions.has(change.version));

  const entries = history.flatMap((version, index) => {
    const made = changes.filter((change) => change.version === version.version);

    return [[toVersionEntry(version, history[index - 1])], toStateEntries(made)].flat();
  });

  return reverseValues([...toStateEntries(orphans), ...entries]);
}

type HistoryVersion = NonNullable<MemoryItem['history']>[number];

function toVersionEntry(version: HistoryVersion, before: HistoryVersion | undefined): HistoryEntry {
  return version.isRemoved
    ? { kind: 'removed', version: version.version }
    : { kind: 'version', version, before: before?.isRemoved === false ? before : null };
}

function toStateEntries(changes: readonly MemoryStateChange[]): HistoryEntry[] {
  return changes.map((change) => ({ kind: 'state-change', change }));
}
