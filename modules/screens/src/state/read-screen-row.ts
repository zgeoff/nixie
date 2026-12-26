import type { Selectable } from 'kysely';
import type { ScreensRead, ScreensTables } from '../types.ts';

export type ScreenRow = Selectable<ScreensTables['screens_screens']>;

export type ScreenKey = { readonly screenID: string } | { readonly sessionID: string };

export async function readScreenRow(tx: ScreensRead, key: ScreenKey): Promise<ScreenRow | null> {
  const query = tx.db.selectFrom('screens_screens').selectAll();

  const row =
    'screenID' in key
      ? await query.where('screen_id', '=', key.screenID).executeTakeFirst()
      : await query.where('session_id', '=', key.sessionID).executeTakeFirst();

  return row ?? null;
}
