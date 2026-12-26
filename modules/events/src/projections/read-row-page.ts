import type { WriteTransaction } from '@heynixie/storage';
import { EVENTS_OWNER } from '../log/events-owner.ts';
import { REPLAY_PAGE } from './constants.ts';

// The next events of the kinds, by their rows alone, so one damaged record fails no page.
export async function readRowPage(
  tx: WriteTransaction,
  kinds: readonly string[],
  afterSeq: number,
): Promise<readonly { readonly event_id: string; readonly seq: number }[]> {
  if (kinds.length === 0) {
    return [];
  }

  const rows = await EVENTS_OWNER.toTables(tx)
    .selectFrom('events_log')
    .select(['event_id', 'seq'])
    .where('seq', '>', afterSeq)
    .where('kind', 'in', kinds)
    .orderBy('seq')
    .limit(REPLAY_PAGE)
    .execute();

  return rows;
}
