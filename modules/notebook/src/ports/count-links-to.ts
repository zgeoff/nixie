import type { ReadTx, SubjectRef } from '@heynixie/kernel';
import { readLinksAt } from '../reads/read-links.ts';
import type { LinkCounts, LinkType, NotebookScope } from '../types.ts';

// How many notes dispute and replace each item, by the item's ID, private ones among them. It names no
// note, so an action that may not read notes may show it to the assistant. An item that no note argues
// with is left out.
export async function countLinksTo(
  tx: ReadTx<NotebookScope>,
  items: readonly SubjectRef[],
): Promise<ReadonlyMap<string, LinkCounts>> {
  const found = new Map<string, LinkCounts>();

  for (const item of items) {
    const links = await readLinksAt(tx, item);

    // Each item of a checklist can link too, so one note can have several links.
    const countNotes = (type: LinkType): number =>
      new Set(links.filter((link) => link.type === type).map((link) => link.from_id)).size;

    const disputes = countNotes('disputes');
    const supersedes = countNotes('supersedes');

    if (disputes + supersedes > 0) {
      found.set(item.id, { disputes, supersedes });
    }
  }

  return found;
}
