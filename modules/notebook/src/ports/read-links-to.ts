import type { ActionOrigin, ReadTx, SubjectRef } from '@heynixie/kernel';
import { LINKS_SHOWN } from '../constants.ts';
import { buildReader } from '../reads/build-reader.ts';
import { isNoteShown } from '../reads/is-note-shown.ts';
import { readLinksAt } from '../reads/read-links.ts';
import { readNoteContents } from '../reads/read-note-contents.ts';
import { readNoteRows } from '../reads/read-note-row.ts';
import type { LinksTo, NotebookOptions, NotebookScope } from '../types.ts';

// The notes that link to each item, by the item's ID, for a caller that may read notes. The user's own
// action never learns here that a private note links to something.
export async function readLinksTo(
  tx: ReadTx<NotebookScope>,
  options: Pick<NotebookOptions, 'isOwner'>,
  action: ActionOrigin,
  items: readonly SubjectRef[],
): Promise<ReadonlyMap<string, LinksTo>> {
  if (items.length === 0 || !action.mayUse('notebook.read')) {
    return new Map();
  }

  const reader = buildReader(options, action, false);

  const rows = await readNoteRows(tx);

  const found = new Map<string, LinksTo>();

  for (const item of items) {
    const all = await readLinksAt(tx, item);

    const links = all.filter((link) => {
      const row = rows.get(link.from_id);

      return row !== undefined && isNoteShown(reader, row);
    });

    if (links.length > 0) {
      const shown = links.slice(0, LINKS_SHOWN);

      const contents = await readNoteContents(tx, [...new Set(shown.map((link) => link.from_id))]);

      found.set(item.id, {
        notes: shown.map((link) => ({
          noteID: link.from_id,
          title: contents.get(link.from_id)?.title ?? null,
          item: link.item,
          type: link.type,
        })),
        total: links.length,
        disputes: links.filter((link) => link.type === 'disputes').length,
        supersedes: links.filter((link) => link.type === 'supersedes').length,
      });
    }
  }

  return found;
}
