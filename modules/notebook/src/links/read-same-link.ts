import type { ReadTx } from '@heynixie/kernel';
import type { UnlinkInput } from '../inputs/link-input.ts';
import { readLinksFrom } from '../reads/read-links.ts';
import type { LinksTable, NotebookScope } from '../types.ts';

// The link with the same ends, item and type, or undefined.
export async function readSameLink(
  tx: ReadTx<NotebookScope>,
  input: UnlinkInput,
): Promise<LinksTable | undefined> {
  const links = await readLinksFrom(tx, input.fromNoteID);

  return links.find(
    (link) =>
      link.to_type === input.to.type &&
      link.to_id === input.to.id &&
      link.type === input.type &&
      link.item === (input.item ?? null),
  );
}
