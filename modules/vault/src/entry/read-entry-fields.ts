import type { DescriptionField } from '@heynixie/kernel';
import { readEntryWords } from '../state/read-entry-words.ts';
import type { VaultReadTx } from '../types.ts';

// The lines of a card that say which entry it is about.
export async function readEntryFields(
  tx: VaultReadTx,
  entryID: string,
): Promise<readonly DescriptionField[]> {
  const all = await readEntryWords(tx, [entryID]);

  const words = all.get(entryID);

  return [
    { label: 'Entry', value: words?.label ?? 'an entry that nixie can’t read' },
    ...(words === undefined || words.username === null
      ? []
      : [{ label: 'Username', value: words.username }]),
  ];
}
