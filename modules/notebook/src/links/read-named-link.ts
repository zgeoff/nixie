import type { ReadTx } from '@heynixie/kernel';
import type { UnlinkInput } from '../inputs/link-input.ts';
import { readLinksFrom } from '../reads/read-links.ts';
import type { LinksTable, NotebookOptions, NotebookScope } from '../types.ts';

// The link of the note with this item, type and target, or undefined. The ID, short or full, is
// compared with the note's own links alone, so a target that is forgotten still matches, and no
// answer says whether an ID names anything else.
export async function readNamedLink(
  tx: ReadTx<NotebookScope>,
  options: Pick<NotebookOptions, 'readShortID'>,
  input: UnlinkInput,
): Promise<LinksTable | undefined> {
  const links = await readLinksFrom(tx, input.fromNoteID);

  const candidates = links.filter(
    (link) => link.type === input.type && link.item === (input.item ?? null),
  );

  for (const link of candidates) {
    const target = { type: link.to_type, id: link.to_id };

    if (input.to === target.id || input.to === (await options.readShortID(tx.wired, target))) {
      return link;
    }
  }

  return undefined;
}
