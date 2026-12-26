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

  // The thread that reads, or null when none does.
  readonly readerID: string | null;
}

// One page of what a search found. Search knows only the words, so the thread, the dates and who
// spoke are checked here, against the service's rows. The cursor holds the last entry's own place,
// so a page after a forget still starts past it.
export async function readFoundPage(
  tx: ReadTx<ThreadsScope>,
  filter: RecordFilter,
  found: FoundRequest,
  scrubText: (text: string) => string,
): Promise<RecordPage> {
  const ranks = new Map(found.hits.map((hit) => [hit.subject.id, toRank(hit, found.order)]));

  const places = await readFoundPlaces(tx, filter, found.hits);

  const after = found.after;

  const left = places
    .filter((place) => ranks.has(place.message_id))
    .map((place) => ({
      id: place.message_id,
      seq: place.seq,
      rank: ranks.get(place.message_id) ?? 0,
    }))
    .filter(
      (one) =>
        after === null || one.rank < after.rank || (one.rank === after.rank && one.seq < after.seq),
    )
    .toSorted((first, second) => second.rank - first.rank || second.seq - first.seq);

  const shown = left.slice(0, found.limit);

  const rows = await readShownRows(
    tx,
    shown.map((one) => one.id),
  );

  const entries = await readRecordEntries(tx, rows, found.readerID, scrubText);

  const last = shown[entries.length - 1];

  return {
    entries,
    next:
      left.length > entries.length && last !== undefined
        ? `${String(last.rank)}_${String(last.seq)}`
        : null,
  };
}

// A whole number, so the cursor holds it exactly. A search by words ranks every match alike, so
// its page runs newest first.
function toRank(hit: SearchHit, order: FoundRequest['order']): number {
  return order === 'best' ? Math.round((hit.similarity ?? 0) * 1_000_000) : 0;
}

interface FoundRow {
  readonly message_id: string;
  readonly seq: number;
}

// Past this many found messages, one statement reads the place of each of the thread's messages,
// in place of checking the found ones by ID: a word that nearly every message holds took 800 ms in
// statements of 500 IDs at 50,000 messages, and takes 30 ms this way.
const MOST_BY_ID = 500;

function readFoundPlaces(
  tx: ReadTx<ThreadsScope>,
  filter: RecordFilter,
  hits: readonly SearchHit[],
): Promise<readonly FoundRow[]> {
  if (hits.length === 0) {
    return Promise.resolve([]);
  }

  const select = buildRecordSelect(tx, filter).select(['message_id', 'seq']);

  if (hits.length > MOST_BY_ID) {
    return select.execute();
  }

  return select
    .where(
      'message_id',
      'in',
      hits.map((hit) => hit.subject.id),
    )
    .execute();
}

// The rows of the shown messages, in the order given.
async function readShownRows(
  tx: ReadTx<ThreadsScope>,
  ids: readonly string[],
): Promise<readonly MessageRow[]> {
  if (ids.length === 0) {
    return [];
  }

  const rows = await tx.db
    .selectFrom('threads_messages')
    .selectAll()
    .where('message_id', 'in', ids)
    .execute();

  const byID = new Map(rows.map((row) => [row.message_id, row]));

  return ids.flatMap((id) => {
    const row = byID.get(id);

    return row === undefined ? [] : [row];
  });
}
