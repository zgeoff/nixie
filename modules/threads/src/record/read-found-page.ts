import type { ReadTx } from '@heynixie/kernel';
import type { SearchHit } from '@heynixie/search';
import type { MessageRow } from '../messages/to-message.ts';
import type { ThreadsScope } from '../types.ts';
import { buildRecordSelect } from './build-record-select.ts';
import type { RecordFilter } from './build-record-select.ts';
import { readRecordEntries } from './read-record-entries.ts';
import type { RecordPage } from './types.ts';

// A found message's place in the order of a page: its rank, best first, then its place in the
// log, newest first.
export interface FoundPlace {
  readonly rank: number;
  readonly seq: number;
}

export interface FoundRequest {
  readonly hits: readonly SearchHit[];

  // newest: a search by words. best: a search by meaning.
  readonly order: 'newest' | 'best';
  readonly after: FoundPlace | null;
  readonly limit: number;
}

// How many found messages one statement checks against the thread, the dates and the speakers.
const BATCH = 500;

// One page of what a search found. Search knows only the words, so the thread, the dates and who
// spoke are checked here, against the service's rows. The cursor holds the last entry's own place,
// so a page after a forget still starts past it.
export async function readFoundPage(
  tx: ReadTx<ThreadsScope>,
  filter: RecordFilter,
  found: FoundRequest,
): Promise<RecordPage> {
  const rows: MessageRow[] = [];

  for (let start = 0; start < found.hits.length; start += BATCH) {
    const ids = found.hits.slice(start, start + BATCH).map((hit) => hit.subject.id);

    rows.push(...(await buildRecordSelect(tx, filter).where('message_id', 'in', ids).execute()));
  }

  const ranks = new Map(found.hits.map((hit) => [hit.subject.id, toRank(hit, found.order)]));

  const ranked = rows
    .map((row) => ({ row, rank: ranks.get(row.message_id) ?? 0 }))
    .toSorted((first, second) => second.rank - first.rank || second.row.seq - first.row.seq);

  const after = found.after;

  const left =
    after === null
      ? ranked
      : ranked.filter(
          (one) => one.rank < after.rank || (one.rank === after.rank && one.row.seq < after.seq),
        );

  const shown = left.slice(0, found.limit);

  const entries = await readRecordEntries(
    tx,
    shown.map((one) => one.row),
  );

  const last = shown[entries.length - 1];

  return {
    entries,
    next:
      left.length > entries.length && last !== undefined
        ? `${String(last.rank)}_${String(last.row.seq)}`
        : null,
  };
}

// A whole number, so the cursor holds it exactly. A search by words ranks every match alike, so
// its page runs newest first.
function toRank(hit: SearchHit, order: FoundRequest['order']): number {
  return order === 'best' ? Math.round((hit.similarity ?? 0) * 1_000_000) : 0;
}
