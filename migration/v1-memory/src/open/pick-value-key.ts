import type { V1KeyRow, V1MemoryRows } from '../types.ts';

// Which v1 key sealed a value, and whether v1 meant it removed. This follows v1's own lookup: a
// version with a key of its own uses it, and any other value uses the item's generation key that
// was current when its record was written.
export type ValueRef =
  | {
      readonly value: 'version';
      readonly itemID: string;
      readonly version: number;
      readonly sequence: number;
    }
  | {
      readonly value: 'version-quote';
      readonly itemID: string;
      readonly version: number;
      readonly recordSequence: number;
    }
  | { readonly value: 'labels'; readonly itemID: string; readonly sequence: number };

export type ValueKey =
  | { readonly kind: 'unresolved' }
  | {
      readonly kind: 'resolved';
      readonly keyID: string;

      // a quote's inner key: the quoted record's key ID, or null when that record had none
      readonly recordKeyID?: string | null;
      readonly isRemoved: boolean;
    };

export function pickValueKey(rows: V1MemoryRows, ref: ValueRef): ValueKey {
  const keys = rows.keys.filter((row) => row.item_id === ref.itemID);
  const isPurging = rows.purgingItemIDs.has(ref.itemID);

  if (ref.value === 'labels') {
    const keyID = pickGenerationKeyID(keys, ref.itemID, ref.sequence);
    const newest = rows.labels.findLast((label) => label.item_id === ref.itemID)?.sequence;

    return {
      kind: 'resolved',
      keyID,
      isRemoved: isMarkedRemoved(keys, keyID) || (isPurging && newest !== ref.sequence),
    };
  }

  const isCurrent = rows.items.find((item) => item.item_id === ref.itemID)?.version === ref.version;
  const versionKey = keys.find((row) => row.kind === 'version' && row.version === ref.version);

  if (ref.value === 'version') {
    const keyID = versionKey?.key_id ?? pickGenerationKeyID(keys, ref.itemID, ref.sequence);

    return {
      kind: 'resolved',
      keyID,
      isRemoved: isMarkedRemoved(keys, keyID) || (isPurging && !isCurrent),
    };
  }

  if (versionKey === undefined) {
    return { kind: 'unresolved' };
  }

  return {
    kind: 'resolved',
    keyID: versionKey.key_id,
    recordKeyID: rows.quotedKeyIDs.get(ref.recordSequence) ?? null,
    isRemoved:
      isMarkedRemoved(keys, versionKey.key_id) ||
      (isPurging && !isCurrent) ||
      rows.forgettingSequences.has(ref.recordSequence),
  };
}

// The generation key with the greatest from_sequence below the record's. Generation 0 is the item's
// own ID and has no row until a purge removes it.
function pickGenerationKeyID(keys: readonly V1KeyRow[], itemID: string, sequence: number): string {
  return (
    keys
      .filter((row) => row.kind === 'generation' && row.from_sequence < sequence)
      .toSorted((left, right) => right.from_sequence - left.from_sequence)[0]?.key_id ?? itemID
  );
}

function isMarkedRemoved(keys: readonly V1KeyRow[], keyID: string): boolean {
  return keys.some((row) => row.key_id === keyID && row.removed_sequence !== null);
}
