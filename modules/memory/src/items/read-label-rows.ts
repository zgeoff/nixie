import type { ReadTx } from '@heynixie/kernel';
import { PINNED_FLAG } from '../constants.ts';
import type { MemoryLabels } from '../state/create-memory-labels.ts';
import type { MemoryScope, MemorySubject, Provenance } from '../types.ts';

export interface LabelRow {
  readonly itemID: string;
  readonly shortID: string;
  readonly version: number;
  readonly wordsVersion: number;
  readonly subject: MemorySubject;

  // The owner's own only when both the fact and its labels are, because a reader sees the labels alone.
  readonly provenance: Provenance;

  // An item whose end time passed reads as retired before the lapse worker gets to it.
  readonly state: 'active' | 'retired';
  readonly isPinned: boolean;
  readonly gist: string;
  readonly topic: string;

  readonly createdAtMs: number;

  // The place of its first change in the log, which orders items made in the same millisecond.
  readonly createdSeq: number;
}

// Each item that nixie can read, with its labels, the newest first. It opens no payload.
export async function readLabelRows(
  tx: ReadTx<MemoryScope>,
  labels: MemoryLabels,
): Promise<readonly LabelRow[]> {
  const rows = await tx.db
    .selectFrom('memory_item_items as item')
    .innerJoin('memory_facts as facts', (join) =>
      join.onRef('facts.item_id', '=', 'item.item_id').onRef('facts.version', '=', 'item.version'),
    )
    .innerJoin('memory_item_changes as created', (join) =>
      join.onRef('created.item_id', '=', 'item.item_id').on('created.kind', '=', 'write'),
    )
    .leftJoin('memory_item_flags as pin', (join) =>
      join.onRef('pin.item_id', '=', 'item.item_id').on('pin.flag', '=', PINNED_FLAG),
    )
    .select([
      'item.item_id',
      'item.short_id',
      'item.version',
      'item.is_retired',
      'item.created_at_ms',
      'facts.subject',
      'facts.provenance',
      'facts.labels_provenance',
      'facts.until_ms',
      'facts.words_version',
      'created.seq',
      'pin.flag',
    ])
    .where('item.is_forgotten', '=', 0)
    .orderBy('created.seq', 'desc')
    .execute();

  const findLabels = labels.find;

  return rows.flatMap((row) => {
    const held = findLabels(row.item_id);

    if (held === null) {
      return [];
    }

    const hasEnded = row.until_ms !== null && row.until_ms <= tx.nowMs;

    return [
      {
        itemID: row.item_id,
        shortID: row.short_id,
        version: row.version,
        wordsVersion: row.words_version,
        subject: row.subject,
        provenance: row.provenance === 'owner' ? row.labels_provenance : 'untrusted',
        state: row.is_retired === 1 || hasEnded ? 'retired' : 'active',
        isPinned: row.flag !== null,
        gist: held.gist,
        topic: held.topic,
        createdAtMs: row.created_at_ms,
        createdSeq: row.seq,
      },
    ];
  });
}
