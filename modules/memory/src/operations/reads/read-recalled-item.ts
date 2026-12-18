import type { ReadTx } from '@heynixie/kernel';
import { PINNED_FLAG } from '../../constants.ts';
import type { MemoryItems } from '../../items/build-memory-items.ts';
import type { FoundItem } from '../../items/read-memory-items.ts';
import { readShownSources } from '../../items/read-shown-sources.ts';
import { toItemID } from '../../items/to-item-id.ts';
import type { HistoryVersion, ItemSearch, MemoryScope, RecalledItem } from '../../types.ts';

export interface RecallShape {
  readonly search?: ItemSearch;
  readonly includeHistory: boolean;
}

// The item as recall shows it. A cited subject that is gone shows as forgotten, and the item stays.
export async function readRecalledItem(
  tx: ReadTx<MemoryScope>,
  items: MemoryItems,
  found: FoundItem,
  shape: RecallShape,
): Promise<RecalledItem> {
  const item = found.item;
  const body = item.body;

  return {
    itemID: toItemID(item.item.id),
    shortID: item.shortID,
    version: item.version,
    state: item.state,
    subject: body.subject,
    provenance: found.facts.provenance,
    text: body.text,
    gist: body.gist,
    topic: body.topic,
    triggers: [...body.triggers],
    isPinned: item.flags.includes(PINNED_FLAG),
    untilMs: body.untilMs,
    createdAtMs: found.createdAtMs,
    editedAtMs: item.atMs,
    sources: [...(await readShownSources(tx, body.sources))],
    ...(shape.search === undefined ? {} : { search: shape.search }),
    ...(shape.includeHistory ? { history: await readHistory(tx, items, found) } : {}),
  };
}

// The versions before the item's first one were removed before it arrived here.
async function readHistory(
  tx: ReadTx<MemoryScope>,
  items: MemoryItems,
  found: FoundItem,
): Promise<HistoryVersion[]> {
  const subject = found.item.item;

  const heads = await items.history(tx, subject);

  const removed: HistoryVersion[] = Array.from(
    { length: found.item.firstVersion - 1 },
    (_unused, index) => ({ version: index + 1, isRemoved: true }),
  );

  const kept: HistoryVersion[] = [];

  for (const head of heads) {
    const read = head.isForgotten ? null : await items.read(tx, subject, head.version);

    kept.push({
      version: head.version,
      isRemoved: false,
      atMs: head.atMs,
      actorID: head.actorID,
      text: read?.kind === 'found' ? read.item.body.text : null,
    });
  }

  return [...removed, ...kept];
}
