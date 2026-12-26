import type { ReadTx } from '@heynixie/kernel';
import type { TextRow, TextsScope } from '../types.ts';

// The row of a text, a forgotten one too, or undefined for an ID that names none.
export function readTextRow(
  tx: Pick<ReadTx<TextsScope>, 'db'>,
  textID: string,
): Promise<TextRow | undefined> {
  return tx.db
    .selectFrom('texts_texts')
    .selectAll()
    .where('text_id', '=', textID)
    .executeTakeFirst();
}
