import type { DescriptionField, ReadTx } from '@heynixie/kernel';
import { readEntries } from '../state/read-entries.ts';
import { readRow } from '../state/read-row.ts';
import type { PlacesScope } from '../types.ts';

// The line of a card or of the activity list that says which entry an action is about.
export async function readPlaceLine(
  tx: Pick<ReadTx<PlacesScope>, 'db' | 'fingerprint' | 'readPayloads'>,
  placeID: string,
): Promise<DescriptionField> {
  const row = await readRow(tx, { placeID });

  const [entry] = row === undefined ? [] : await readEntries(tx, [row]);

  if (entry === undefined) {
    return { label: 'Place', value: 'no longer on the list' };
  }

  const place = entry.place ?? "a place whose record nixie can't read";

  return { label: 'Place', value: entry.name === null ? place : `${place} (${entry.name})` };
}
