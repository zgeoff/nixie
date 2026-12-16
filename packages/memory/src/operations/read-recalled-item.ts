import type { WriteTx } from '@heynixie/core';
import type { HistoryVersion, ItemRow, ItemSearch, RecalledItem } from '../types.ts';
import { readItemContent } from './read-item-content.ts';
import { readShownSources } from './read-shown-sources.ts';

export interface RecallShape {
  readonly search?: ItemSearch;
  readonly includeHistory: boolean;
}

// The item as recall shows it, or undefined for an item with no readable content. A cited event
// that is gone shows as forgotten, and the item stays.
export function readRecalledItem(
  tx: WriteTx,
  row: ItemRow,
  options: RecallShape,
): RecalledItem | undefined {
  const content = row.contentEventID === null ? null : readItemContent(tx, row.contentEventID);

  if (
    content === null ||
    row.state === 'forgotten' ||
    row.subject === null ||
    row.provenance === null
  ) {
    return undefined;
  }

  return {
    itemID: row.itemID,
    shortID: row.shortID,
    version: row.version,
    state: row.state,
    subject: row.subject,
    provenance: row.provenance,
    text: content.text,
    gist: content.gist,
    topic: content.topic,
    triggers: content.triggers,
    isPinned: row.isPinned,
    untilMs: row.untilMs,
    createdAtMs: row.createdAtMs,
    editedAtMs: row.editedAtMs,
    sources: readShownSources(tx, content.eventIDs),
    ...(options.search === undefined ? {} : { search: options.search }),
    ...(options.includeHistory ? { history: readHistory(tx, row.itemID) } : {}),
  };
}

// The versions before the first one the item holds were removed before it arrived here.
function readHistory(tx: WriteTx, itemID: string): readonly HistoryVersion[] {
  const kept = readKeptVersions(tx, itemID);
  const first = kept[0]?.version ?? 1;

  const removed = Array.from({ length: first - 1 }, (_unused, index) => ({
    version: index + 1,
    isRemoved: true as const,
  }));

  return [...removed, ...kept];
}

function readKeptVersions(tx: WriteTx, itemID: string): readonly HistoryVersion[] {
  return tx
    .all(
      'SELECT version, event_id, at_ms, actor_id FROM memory_versions WHERE item_id = ? ORDER BY version',
      itemID,
    )
    .flatMap((row) => {
      const eventID = row['event_id'];
      const actorID = row['actor_id'];

      if (typeof eventID !== 'string' || typeof actorID !== 'string') {
        return [];
      }

      return [
        {
          version: Number(row['version']),
          isRemoved: false as const,
          atMs: Number(row['at_ms']),
          actorID,
          text: readItemContent(tx, eventID)?.text ?? null,
        },
      ];
    });
}
