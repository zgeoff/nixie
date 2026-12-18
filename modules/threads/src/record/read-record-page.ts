import type { ReadTx } from '@heynixie/kernel';
import type { SearchHit } from '@heynixie/search';
import type { Selectable } from 'kysely';
import { text } from '../messages/own-types.ts';
import type { ThreadsScope, ThreadsTables } from '../types.ts';

export type Speaker = 'user' | 'assistant' | 'others';

export interface RecordFilter {
  readonly threadID: string;

  // user: the user's messages. assistant: what the thread itself said. others: words from another
  // thread, a feature or another actor.
  readonly include: readonly Speaker[];
  readonly fromMs?: number;
  readonly toMs?: number;
}

export interface RecordEntry {
  readonly messageID: string;
  readonly who: Speaker;
  readonly atMs: number;

  // Null once the message was forgotten.
  readonly text: string | null;
  readonly files: readonly string[];
  readonly isCut: boolean;
}

export interface RecordPage {
  readonly entries: readonly RecordEntry[];

  // Pass it back as after for the next page, or null on the last.
  readonly next: string | null;
}

export interface PageRequest {
  readonly order: 'oldest' | 'newest';
  readonly after: string | null;
  readonly limit: number;
}

// One page in time order, with no search.
export async function readRecordPage(
  tx: ReadTx<ThreadsScope>,
  filter: RecordFilter,
  page: PageRequest,
): Promise<RecordPage> {
  const isNewest = page.order === 'newest';
  const direction = isNewest ? 'desc' : 'asc';
  const past = isNewest ? '<' : '>';

  let select = selectRows(tx, filter)
    .orderBy('seq', direction)
    .limit(page.limit + 1);

  if (page.after !== null) {
    select = select.where('seq', past, Number(page.after));
  }

  const rows = await select.execute();

  const shown = rows.slice(0, page.limit);

  return {
    entries: await openEntries(tx, shown),
    next: rows.length > page.limit ? String(shown.at(-1)?.seq) : null,
  };
}

export interface FoundRequest {
  readonly hits: readonly SearchHit[];
  readonly order: 'newest' | 'best';
  readonly after: string | null;
  readonly limit: number;
}

const BATCH = 500;

// One page of what a search found: newest first by words, best first by meaning. Search knows only
// the words, so the thread, the dates and who spoke are checked here, against the service's rows.
export async function readFoundPage(
  tx: ReadTx<ThreadsScope>,
  filter: RecordFilter,
  found: FoundRequest,
): Promise<RecordPage> {
  const rows: MessageRow[] = [];

  for (let start = 0; start < found.hits.length; start += BATCH) {
    const ids = found.hits.slice(start, start + BATCH).map((hit) => hit.subject.id);

    rows.push(...(await selectRows(tx, filter).where('message_id', 'in', ids).execute()));
  }

  const ranks = new Map(
    found.hits.map((hit) => [hit.subject.id, Math.round((hit.similarity ?? 0) * 1_000_000)]),
  );

  const ranked = rows
    .map((row) => ({ row, rank: found.order === 'best' ? (ranks.get(row.message_id) ?? 0) : 0 }))
    .toSorted((first, second) => second.rank - first.rank || second.row.seq - first.row.seq);

  // The cursor holds the last entry's own place, so a page after a forget still starts past it.
  const [rank = 0, seq = 0] = found.after?.split('_').map(Number) ?? [];

  const left =
    found.after === null
      ? ranked
      : ranked.filter((one) => one.rank < rank || (one.rank === rank && one.row.seq < seq));

  const shown = left.slice(0, found.limit);
  const last = shown.at(-1);

  return {
    entries: await openEntries(
      tx,
      shown.map((one) => one.row),
    ),
    next:
      left.length > found.limit && last !== undefined
        ? `${String(last.rank)}_${String(last.row.seq)}`
        : null,
  };
}

// One message whole, from any thread, or null when there is none.
export async function readWholeMessage(
  tx: ReadTx<ThreadsScope>,
  messageID: string,
): Promise<RecordEntry | null> {
  const row = await tx.db
    .selectFrom('threads_messages')
    .selectAll()
    .where('message_id', '=', messageID)
    .where('type', '=', 'threads.text')
    .executeTakeFirst();

  const [entry] = row === undefined ? [] : await openEntries(tx, [row], Number.POSITIVE_INFINITY);

  return entry ?? null;
}

function selectRows(tx: ReadTx<ThreadsScope>, filter: RecordFilter) {
  let select = tx.db
    .selectFrom('threads_messages')
    .selectAll()
    .where('thread_id', '=', filter.threadID)
    .where('type', '=', 'threads.text')
    .where((eb) =>
      eb.or(
        filter.include.map((who) => {
          if (who === 'user') {
            return eb('from_kind', '=', 'user');
          }

          return who === 'assistant'
            ? eb('from_kind', '=', 'self')
            : eb('from_kind', 'in', ['actor', 'thread', 'feature']);
        }),
      ),
    );

  if (filter.fromMs !== undefined) {
    select = select.where('at_ms', '>=', filter.fromMs);
  }

  if (filter.toMs !== undefined) {
    select = select.where('at_ms', '<', filter.toMs);
  }

  return select;
}

const CUT_AT = 2000;

type MessageRow = Selectable<ThreadsTables['threads_messages']>;

async function openEntries(
  tx: ReadTx<ThreadsScope>,
  rows: readonly MessageRow[],
  cutAt = CUT_AT,
): Promise<readonly RecordEntry[]> {
  const payloads = await tx.readPayloads(rows.map((row) => row.event_id));

  return rows.map((row) => {
    const payload = payloads.get(row.event_id);

    const said =
      payload?.kind === 'present' ? text.value.safeParse(payload.payload['value']).data : undefined;

    return {
      messageID: row.message_id,
      who: pickSpeaker(row.from_kind),
      atMs: row.at_ms,
      text: said?.text.slice(0, cutAt) ?? null,
      files: said?.files ?? [],
      isCut: (said?.text.length ?? 0) > cutAt,
    };
  });
}

function pickSpeaker(kind: MessageRow['from_kind']): Speaker {
  if (kind === 'user') {
    return 'user';
  }

  return kind === 'self' ? 'assistant' : 'others';
}
