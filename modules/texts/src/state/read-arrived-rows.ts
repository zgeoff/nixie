import type { ReadTx } from '@heynixie/kernel';
import type { TextRow, TextsScope } from '../types.ts';

interface RowsQuery {
  // Only those older than this one, or null to start at the newest.
  readonly before: TextRow | null;
  readonly limit: number;
  readonly sinceMs?: number;

  // Only those that came to this connected number.
  readonly numberID?: string;
}

// The texts that arrived and that nobody forgot, newest first.
export function readArrivedRows(
  tx: Pick<ReadTx<TextsScope>, 'db'>,
  query: RowsQuery,
): Promise<readonly TextRow[]> {
  const before = query.before;
  const numberID = query.numberID;

  return tx.db
    .selectFrom('texts_texts')
    .selectAll()
    .where('direction', '=', 'in')
    .where('event_id', 'is not', null)
    .where('at_ms', '>=', query.sinceMs ?? 0)
    .$if(numberID !== undefined, (rows) => rows.where('number_id', '=', numberID ?? ''))
    .$if(before !== null, (rows) =>
      rows.where((eb) =>
        eb.or([
          eb('at_ms', '<', before?.at_ms ?? 0),
          eb.and([eb('at_ms', '=', before?.at_ms ?? 0), eb('seq', '<', before?.seq ?? 0)]),
        ]),
      ),
    )
    .orderBy('at_ms', 'desc')
    .orderBy('seq', 'desc')
    .limit(query.limit)
    .execute();
}
