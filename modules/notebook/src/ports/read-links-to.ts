import type { ActionOrigin, ReadTx, SubjectRef } from '@heynixie/kernel';
import { LINKS_SHOWN } from '../constants.ts';
import { readAsker } from '../reads/read-asker.ts';
import { readLinksAt } from '../reads/read-links.ts';
import { readNoteContents } from '../reads/read-note-contents.ts';
import { readNoteRows } from '../reads/read-note-row.ts';
import type { LinksTable, LinksTo, NotebookOptions, NotebookScope } from '../types.ts';

// The notes that link to each item, by the item's ID, for a caller that may read notes.
export async function readLinksTo(
  tx: ReadTx<NotebookScope>,
  options: Pick<NotebookOptions, 'agents'>,
  action: ActionOrigin,
  items: readonly SubjectRef[],
): Promise<ReadonlyMap<string, LinksTo>> {
  if (items.length === 0 || !action.mayUse('notebook.read')) {
    return new Map();
  }

  const linked = new Map<string, LinksTable[]>();

  for (const item of items) {
    const links = await readLinksAt(tx, item);

    linked.set(item.id, links);
  }

  const fromIDs = [...linked.values()].flatMap((links) => links.map((link) => link.from_id));

  if (fromIDs.length === 0) {
    return new Map();
  }

  const asker = await readAsker(tx, options, action.actor);
  const rows = await readNoteRows(tx, asker, [...new Set(fromIDs)]);

  const found = new Map<string, LinksTo>();
  const byItem = new Map<string, LinksTable[]>();
  const noteIDs = new Set<string>();

  for (const [itemID, all] of linked) {
    const links = all.filter((link) => rows.has(link.from_id));

    if (links.length > 0) {
      byItem.set(itemID, links);

      for (const link of links.slice(0, LINKS_SHOWN)) {
        noteIDs.add(link.from_id);
      }
    }
  }

  const contents = await readNoteContents(tx, [...noteIDs]);

  for (const [id, links] of byItem) {
    const shown = links.slice(0, LINKS_SHOWN);

    const countNotes = (type: 'disputes' | 'supersedes'): number =>
      new Set(links.filter((link) => link.type === type).map((link) => link.from_id)).size;

    found.set(id, {
      notes: shown.map((link) => ({
        noteID: link.from_id,
        title: contents.get(link.from_id)?.title ?? null,
        item: link.item,
        type: link.type,
      })),
      total: links.length,
      disputes: countNotes('disputes'),
      supersedes: countNotes('supersedes'),
    });
  }

  return found;
}
