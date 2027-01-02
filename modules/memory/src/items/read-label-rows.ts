import type { ReadTx } from '@heynixie/kernel';
import type { MemoryParts } from '../operations/types.ts';
import type { MemoryScope, MemorySubject } from '../types.ts';
import { readAboutName } from './read-about-name.ts';
import { readHeldMemory } from './read-held-memory.ts';
import type { MemoryReach } from './read-held-memory.ts';

export interface LabelRow {
  readonly itemID: string;
  readonly shortID: string;
  readonly version: number;
  readonly wordsVersion: number;
  readonly subject: MemorySubject;

  // An item whose end time passed reads as retired before the lapse worker gets to it.
  readonly state: 'active' | 'retired';
  readonly gist: string;
  readonly topic: string;

  readonly createdAtMs: number;

  // The place of its first change in the log, which orders items made in the same millisecond.
  readonly createdSeq: number;
  readonly agentID: string | null;
  readonly isSystem: boolean;

  // whether the caller made it
  readonly isOwn: boolean;

  // the agent that a note about itself is about, when that isn't the reader
  readonly aboutName: string | null;
}

// Each item within the caller's reach that nixie can read, with its labels, the newest first. It opens
// no payload.
export async function readLabelRows(
  tx: ReadTx<MemoryScope>,
  parts: Pick<MemoryParts, 'items' | 'agents' | 'readAgentName' | 'labels'>,
  query: Omit<MemoryReach, 'itemIDs'>,
): Promise<readonly LabelRow[]> {
  const owners = await readHeldMemory(tx, parts, query);

  const rows = await tx.db
    .selectFrom('memory_item_items as item')
    .innerJoin('memory_facts as facts', (join) =>
      join.onRef('facts.item_id', '=', 'item.item_id').onRef('facts.version', '=', 'item.version'),
    )
    .innerJoin('memory_item_changes as created', (join) =>
      join.onRef('created.item_id', '=', 'item.item_id').on('created.kind', '=', 'write'),
    )
    .select([
      'item.item_id',
      'item.short_id',
      'item.version',
      'item.is_retired',
      'item.created_at_ms',
      'facts.subject',
      'facts.until_ms',
      'facts.words_version',
      'created.seq',
    ])
    .where('item.is_forgotten', '=', 0)
    .orderBy('created.seq', 'desc')
    .execute();

  const findLabels = parts.labels.find;
  const listed: LabelRow[] = [];

  for (const row of rows) {
    const held = findLabels(row.item_id);
    const owner = owners.get(row.item_id);

    if (held === null || owner === undefined) {
      continue;
    }

    const hasEnded = row.until_ms !== null && row.until_ms <= tx.nowMs;

    listed.push({
      itemID: row.item_id,
      shortID: row.short_id,
      version: row.version,
      wordsVersion: row.words_version,
      subject: row.subject,
      state: row.is_retired === 1 || hasEnded ? 'retired' : 'active',
      gist: held.gist,
      topic: held.topic,
      createdAtMs: row.created_at_ms,
      createdSeq: row.seq,
      agentID: owner.agentID,
      isSystem: owner.isSystem,
      isOwn: owner.isOwn,
      aboutName: await readAboutName(tx, parts, row.subject, owner),
    });
  }

  return listed;
}
