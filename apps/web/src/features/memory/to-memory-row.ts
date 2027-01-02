import { match } from 'ts-pattern';
import type { ListedMemory, MemoryItem, MemoryRow } from './types.ts';

export function toMemoryRow(listed: ListedMemory): MemoryRow {
  return match(listed)
    .with({ kind: 'item' }, (held) => toItemRow(held.item))
    .with({ kind: 'damaged' }, (held) => ({
      itemID: held.itemID,
      shortID: held.shortID,
      title: "This item's words can't be read",
      meta: `${held.shortID} · You can still forget it`,
      subject: null,
      held: { version: held.version, state: held.state },
      owned: { agentID: held.agentID, isSystem: held.isSystem },
    }))
    .with({ kind: 'forgotten' }, (held) => ({
      itemID: held.itemID,
      shortID: held.shortID,
      title: 'Forgotten',
      meta: `${held.shortID} · first saved ${formatDay(held.createdAtMs)}`,
      subject: null,
      held: null,
      owned: { agentID: held.agentID, isSystem: held.isSystem },
    }))
    .exhaustive();
}

export function toItemRow(item: MemoryItem): MemoryRow {
  return {
    itemID: item.itemID,
    shortID: item.shortID,
    title: item.gist === '' ? item.text : item.gist,
    ...(item.gist === '' || item.gist === item.text ? {} : { preview: item.text }),
    topic: item.topic,
    ...(item.sources.length === 0
      ? {}
      : { meta: `${item.sources.length} ${item.sources.length === 1 ? 'source' : 'sources'}` }),
    subject: item.subject,
    held: { version: item.version, state: item.state },
    owned: { agentID: item.agentID, isSystem: item.isSystem },
  };
}

function formatDay(atMs: number): string {
  return new Date(atMs).toLocaleDateString(undefined, { dateStyle: 'medium' });
}
