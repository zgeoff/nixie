import type { ActionOrigin, ReadTx, SubjectRef } from '@heynixie/kernel';
import { readAsker } from '../reads/read-asker.ts';
import { readLinksAt } from '../reads/read-links.ts';
import { readNoteRows } from '../reads/read-note-row.ts';
import type { LinkCounts, LinkType, LinksTable, NotebookOptions, NotebookScope } from '../types.ts';

export interface CountRequest {
  readonly action: ActionOrigin;
  readonly items: readonly SubjectRef[];
}

// How many notes dispute and replace each item, by the item's ID, private ones among them, among the
// notes within reach. It names no note, so an action that may not read notes may show it to the
// assistant. An item that no note argues with is left out.
export async function countLinksTo(
  tx: ReadTx<NotebookScope>,
  options: Pick<NotebookOptions, 'agents'>,
  request: CountRequest,
): Promise<ReadonlyMap<string, LinkCounts>> {
  const found = new Map<string, LinkCounts>();

  const linked: { readonly itemID: string; readonly links: readonly LinksTable[] }[] = [];

  for (const item of request.items) {
    const links = await readLinksAt(tx, item);

    if (links.length > 0) {
      linked.push({ itemID: item.id, links });
    }
  }

  if (linked.length === 0) {
    return found;
  }

  const asker = await readAsker(tx, options, request.action.actor);

  const fromIDs = linked.flatMap((entry) => entry.links.map((link) => link.from_id));

  const rows = await readNoteRows(tx, asker, [...new Set(fromIDs)]);

  for (const entry of linked) {
    const links = entry.links.filter((link) => rows.has(link.from_id));

    // Each item of a checklist can link too, so one note can have several links.
    const countNotes = (type: LinkType): number =>
      new Set(links.filter((link) => link.type === type).map((link) => link.from_id)).size;

    const disputes = countNotes('disputes');
    const supersedes = countNotes('supersedes');

    if (disputes + supersedes > 0) {
      found.set(entry.itemID, { disputes, supersedes });
    }
  }

  return found;
}
