import type { ReadTx } from '@heynixie/kernel';
import { formatPlace } from '../parse/format-place.ts';
import { parsePlace } from '../parse/parse-place.ts';
import { readEntries } from '../state/read-entries.ts';
import { readRow } from '../state/read-row.ts';
import type { PlacesScope } from '../types.ts';

// Opens each entry that the list holds for the places a card names by their text. The kernel then knows
// that the card repeats their words, so forgetting an entry closes the card and erases it.
export async function openHeldEntries(
  tx: Pick<ReadTx<PlacesScope>, 'db' | 'fingerprint' | 'readPayloads'>,
  texts: readonly string[],
): Promise<void> {
  const kept = texts.flatMap((text) => {
    const parsed = parsePlace(text);

    return parsed.kind === 'place' ? [formatPlace(parsed.place)] : [];
  });

  const rows = await Promise.all(kept.map((text) => readRow(tx, { text })));

  await readEntries(
    tx,
    rows.filter((row) => row !== undefined),
  );
}
