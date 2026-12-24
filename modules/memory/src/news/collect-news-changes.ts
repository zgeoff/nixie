import type { ChangesTable } from '../types.ts';

export interface NewsChange extends Pick<
  ChangesTable,
  'item_id' | 'seq' | 'made_by' | 'thread_id'
> {
  readonly kind: 'write' | 'edit' | 'retire' | 'restore' | 'flag';
}

export interface OutsideChange {
  readonly itemID: string;
  readonly change: 'remembered' | 'edited' | 'retired' | 'restored' | 'ended';
  readonly by: ChangesTable['made_by'];
  readonly threadID: string | null;
}

// The last change of each item, the oldest first, out of changes in the order of the log. An item that
// the thread changed last holds nothing it doesn't know.
export function collectNewsChanges(
  changes: readonly NewsChange[],
  threadID: string,
): readonly OutsideChange[] {
  const lastOf = new Map<string, NewsChange>();

  const newItems = new Set(
    changes
      .filter((change) => change.kind === 'write' && change.thread_id !== threadID)
      .map((change) => change.item_id),
  );

  for (const change of changes) {
    lastOf.delete(change.item_id);
    lastOf.set(change.item_id, change);
  }

  return [...lastOf.values()]
    .filter((change) => change.thread_id !== threadID)
    .map((change) => ({
      itemID: change.item_id,
      change: pickChange(change, newItems),
      by: change.made_by,
      threadID: change.thread_id,
    }));
}

const STATE_WORDS = {
  write: 'remembered',
  edit: 'edited',
  retire: 'retired',
  restore: 'restored',
  flag: 'edited',
} as const;

function pickChange(change: NewsChange, newItems: ReadonlySet<string>): OutsideChange['change'] {
  if (change.kind === 'retire') {
    return change.made_by === 'end-time' ? 'ended' : 'retired';
  }

  return newItems.has(change.item_id) ? 'remembered' : STATE_WORDS[change.kind];
}
