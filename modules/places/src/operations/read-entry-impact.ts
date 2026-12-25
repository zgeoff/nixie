import type { Impact, ReadTx } from '@heynixie/kernel';
import { PLACE_SUBJECT_TYPE } from '../constants.ts';
import { formatPlace } from '../parse/format-place.ts';
import { parsePlace } from '../parse/parse-place.ts';
import { readRow } from '../state/read-row.ts';
import type { PlacesScope } from '../types.ts';

// The impact of an action on places that it names by their text, with each entry the list holds for
// them, so forgetting an entry closes the card that names it.
export async function readEntryImpact(
  tx: Pick<ReadTx<PlacesScope>, 'db' | 'fingerprint'>,
  impact: Impact,
  texts: readonly string[],
): Promise<Impact> {
  const rows = await Promise.all(
    texts.map((text) => {
      const parsed = parsePlace(text);

      return parsed.kind === 'place' ? readRow(tx, { text: formatPlace(parsed.place) }) : undefined;
    }),
  );

  const uses = rows.flatMap((row) =>
    row === undefined ? [] : [{ type: PLACE_SUBJECT_TYPE, id: row.place_id }],
  );

  return uses.length === 0 ? impact : { ...impact, uses };
}
