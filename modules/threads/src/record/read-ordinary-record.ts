import type { ReadTx } from '@heynixie/kernel';
import type { QueryVector, SearchQueries, SearchRequest } from '@heynixie/search';
import { sql } from 'kysely';
import invariant from 'tiny-invariant';
import { RECORD_CUT_AT, RECORD_PAGE_BYTES } from '../constants.ts';
import type { MessageRow } from '../messages/to-message.ts';
import type { Text } from '../messages/types.ts';
import type { ThreadsScope } from '../types.ts';
import { buildRecordSelect } from './build-record-select.ts';
import { parseTextValue } from './parse-text-value.ts';
import { pickPageEntries } from './pick-page-entries.ts';
import type { RecordCursor } from './pick-record-cursor.ts';
import { pickShownSpans } from './pick-shown-spans.ts';
import { pickTextPage } from './pick-text-page.ts';
import type { WholeMessagePage } from './read-whole-message.ts';
import { scrubTextValue } from './scrub-text-value.ts';
import { toRecordEntry } from './to-record-entry.ts';
import type {
  OrdinaryRecordLookup,
  OrdinaryRecordPlace,
  OrdinaryRecordThread,
  RecordEntry,
  RecordFailure,
  RecordPlaceQuery,
} from './types.ts';

interface ReadRequest {
  readonly query?: string;
  readonly about?: string;
  readonly threadID?: string;
  readonly participantID?: string;
  readonly messageID?: string;
  readonly from?: number;
  readonly to?: number;
  readonly include?: RecordPlaceQuery['include'];
  readonly newestFirst?: true;
  readonly limit?: number;
}

interface RecordReadOptions {
  readonly lookup: OrdinaryRecordLookup;
  readonly inboxSearch: SearchQueries;
  readonly types: readonly string[];
  readonly readerID: string | null;
  readonly cursor: RecordCursor;
  readonly vector: QueryVector;
  readonly scrubText: (text: string) => string;
}

const PAGE_SHELL_BYTES = JSON.stringify({
  entries: [],
  next: `${'9'.repeat(15)}_${'9'.repeat(15)}`,
}).length;

const ENTRY_MAX_BYTES = RECORD_PAGE_BYTES - PAGE_SHELL_BYTES;

export async function readOrdinaryRecord(
  tx: ReadTx<ThreadsScope>,
  request: ReadRequest,
  options: RecordReadOptions,
): Promise<WholeMessagePage | { readonly kind: 'unknown-thread' | 'meaning-not-ready' }> {
  const isSearch = request.query !== undefined || request.about !== undefined;
  const isExact = request.messageID !== undefined;
  const includesFailures = !isSearch && !isExact;

  const threadID =
    includesFailures && request.threadID === undefined && options.readerID !== null
      ? await options.lookup.readThread(tx.wired, options.readerID)
      : request.threadID;

  if (includesFailures && (threadID === null || threadID === undefined)) {
    return { kind: 'unknown-thread' };
  }

  const asked: RecordPlaceQuery = {
    ...(threadID === null || threadID === undefined ? {} : { threadID }),
    ...(request.participantID === undefined ? {} : { participantID: request.participantID }),
    ...(request.messageID === undefined ? {} : { messageID: request.messageID }),
    ...(request.from === undefined ? {} : { fromMs: request.from }),
    ...(request.to === undefined ? {} : { toMs: request.to }),
    ...(isExact ? {} : { include: request.include ?? ['user', 'assistant'] }),
    includesFailures,
  };

  const named = await options.lookup.readPlaces(tx.wired, asked);

  const filter = named === null ? await readInboxFilter(tx, options.lookup, asked) : asked;
  const scope = filter === asked ? named : await options.lookup.readPlaces(tx.wired, filter);

  if (scope === null) {
    return { kind: isExact ? 'unknown-message' : 'unknown-thread' };
  }

  const selectedThreads = scope.threads.filter(
    (thread) => filter.threadID === undefined || thread.threadID === filter.threadID,
  );

  const threads = new Set(selectedThreads.map((thread) => thread.threadID));

  const current = scope.places.filter((place) => isEligible(place, threads, filter));

  const inboxRows = await readInboxPlaces(tx, options.types, selectedThreads, filter);

  const mirrored = new Set(
    current.flatMap((place) =>
      place.kind === 'message' && place.sourceMessageID !== undefined
        ? [place.sourceMessageID]
        : [],
    ),
  );

  const inboxOnly = isExact
    ? inboxRows
    : inboxRows.filter((place) => !mirrored.has(place.row.message_id));

  const forgotten = await readForgottenSources(tx, [...mirrored]);

  const places = [...current, ...inboxOnly];

  if (isExact) {
    const place = places.find((one) => isMessageMatch(one, request.messageID));

    if (place === undefined) {
      return { kind: 'unknown-message' };
    }

    const [entry] = await readEntries(tx, [place], { ...options, showsThread: false, forgotten });

    const start = options.cursor.kind === 'message' ? options.cursor.start : 0;

    return entry === undefined || 'kind' in entry
      ? { kind: 'unknown-message' }
      : pickWholeEntry(entry, start);
  }

  const limit = request.limit ?? 20;
  const order = isSearch || request.newestFirst === true ? -1 : 1;
  const searchable = current.filter((place) => !hasForgottenSource(place, forgotten));
  const ranks = isSearch ? pickRanks(request, options, searchable, inboxOnly) : null;

  if (isSearch && ranks === null) {
    return { kind: 'meaning-not-ready' };
  }

  const matching = places
    .flatMap((place) => {
      const id = pickMessageID(place);
      const rank = id === null ? undefined : ranks?.get(id);

      return ranks !== null && rank === undefined ? [] : [{ place, rank: rank ?? 0 }];
    })
    .filter((one) => isPast(options.cursor, one.place.seq, one.rank, order))
    .toSorted(
      (first, second) => second.rank - first.rank || order * (first.place.seq - second.place.seq),
    );

  const onPage = matching.slice(0, limit).map((one) => one.place);
  const showsThread = isSearch && threadID === undefined;

  const shown = await readEntries(tx, onPage, { ...options, showsThread, forgotten });

  const entries = pickPageEntries(
    shown.map((entry) => pickListEntry(entry)),
    ENTRY_MAX_BYTES,
  );

  const last = matching[entries.length - 1];

  if (matching.length <= entries.length || last === undefined) {
    return { kind: 'page', page: { entries, next: null } };
  }

  const next = isSearch ? `${last.rank}_${last.place.seq}` : String(last.place.seq);

  return { kind: 'page', page: { entries, next } };
}

// What the query asks for when its thread is the inbox of one participant: the messages of the public
// thread that the inbox holds. Any other query stays as it is.
async function readInboxFilter(
  tx: ReadTx<ThreadsScope>,
  lookup: OrdinaryRecordLookup,
  asked: RecordPlaceQuery,
): Promise<RecordPlaceQuery> {
  if (asked.threadID === undefined || asked.participantID !== undefined) {
    return asked;
  }

  const threadID = await lookup.readThread(tx.wired, asked.threadID);

  return threadID === null
    ? asked
    : { ...asked, threadID, inboxID: asked.threadID, includesFailures: false };
}

function isEligible(
  place: OrdinaryRecordPlace,
  threads: ReadonlySet<string>,
  filter: RecordPlaceQuery,
): boolean {
  if (
    !threads.has(place.threadID) ||
    (filter.threadID !== undefined && place.threadID !== filter.threadID) ||
    (filter.fromMs !== undefined && place.atMs < filter.fromMs) ||
    (filter.toMs !== undefined && place.atMs >= filter.toMs)
  ) {
    return false;
  }

  if (place.kind === 'failed-turn') {
    return filter.includesFailures;
  }

  return (
    (filter.messageID === undefined || isMessageMatch(place, filter.messageID)) &&
    (filter.include === undefined || filter.include.includes(place.who))
  );
}

type InboxRow = Pick<MessageRow, 'message_id' | 'thread_id' | 'seq'>;

interface InboxThread {
  readonly threadID: string;
  readonly participantID: string;
}

type Place =
  | OrdinaryRecordPlace
  | {
      readonly kind: 'inbox';
      readonly row: InboxRow;
      readonly thread: InboxThread;
      readonly seq: number;
    };

function isMessageMatch(place: Place, messageID: string | undefined): boolean {
  return (
    messageID !== undefined &&
    (pickMessageID(place) === messageID ||
      (place.kind === 'message' && place.sourceMessageID === messageID))
  );
}

function pickMessageID(place: Place): string | null {
  if (place.kind === 'failed-turn') {
    return null;
  }

  return place.kind === 'inbox' ? place.row.message_id : place.messageID;
}

async function readInboxPlaces(
  tx: ReadTx<ThreadsScope>,
  types: readonly string[],
  threads: readonly OrdinaryRecordThread[],
  filter: RecordPlaceQuery,
): Promise<readonly Extract<Place, { kind: 'inbox' }>[]> {
  const inboxes = new Map(
    threads.flatMap((thread) =>
      thread.inboxes.map(
        (inbox) =>
          [
            inbox.inboxID,
            { threadID: thread.threadID, participantID: inbox.participantID },
          ] as const,
      ),
    ),
  );

  if (inboxes.size === 0) {
    return [];
  }

  let select = buildRecordSelect(tx, {
    threadID: [...inboxes.keys()],
    types,
    include: filter.include ?? ['user', 'assistant', 'others'],
    ...(filter.fromMs === undefined ? {} : { fromMs: filter.fromMs }),
    ...(filter.toMs === undefined ? {} : { toMs: filter.toMs }),
  }).select(['message_id', 'thread_id', 'seq']);

  if (filter.messageID !== undefined) {
    select = select.where('message_id', '=', filter.messageID);
  }

  const rows = await select.execute();

  return rows.flatMap((row) => {
    const thread = inboxes.get(row.thread_id);

    return thread === undefined ? [] : [{ kind: 'inbox' as const, row, thread, seq: row.seq }];
  });
}

async function readForgottenSources(
  tx: ReadTx<ThreadsScope>,
  messageIDs: readonly string[],
): Promise<ReadonlySet<string>> {
  if (messageIDs.length === 0) {
    return new Set();
  }

  const rows = await tx.db
    .selectFrom('threads_messages')
    .select('message_id')
    .where('is_forgotten', '=', 1)
    .where((eb) =>
      eb(
        sql`${eb.ref('message_id')} in (select value from json_each(${JSON.stringify(messageIDs)}))`,
        '=',
        1,
      ),
    )
    .execute();

  return new Set(rows.map((row) => row.message_id));
}

interface EntryOptions extends Pick<RecordReadOptions, 'lookup' | 'readerID' | 'scrubText'> {
  readonly showsThread: boolean;
  readonly forgotten: ReadonlySet<string>;
}

async function readEntries(
  tx: ReadTx<ThreadsScope>,
  places: readonly Place[],
  options: EntryOptions,
): Promise<readonly (RecordEntry | RecordFailure)[]> {
  const inboxMessageIDs = places.flatMap((place) =>
    place.kind === 'inbox' ? [place.row.message_id] : [],
  );

  const recentIDs = places.flatMap((place) =>
    place.kind === 'message' && !hasForgottenSource(place, options.forgotten)
      ? [place.messageID]
      : [],
  );

  const [rows, texts] = await Promise.all([
    inboxMessageIDs.length === 0
      ? []
      : tx.db
          .selectFrom('threads_messages')
          .selectAll()
          .where('message_id', 'in', inboxMessageIDs)
          .execute(),
    recentIDs.length === 0
      ? new Map<string, Text | null>()
      : options.lookup.readTexts(tx.wired, recentIDs),
  ]);

  const originIDs = new Set(
    rows.flatMap((row) => (row.from_kind === 'thread' ? [row.from_id] : [])),
  );

  const [payloads, origins] = await Promise.all([
    tx.readPayloads(rows.map((row) => row.event_id)),
    Promise.all(
      [...originIDs].map(async (inboxID) => {
        const publicID = await options.lookup.readThread(tx.wired, inboxID);

        return [inboxID, publicID] as const;
      }),
    ),
  ]);

  const publicOrigins = new Map(origins);
  const byID = new Map(rows.map((row) => [row.message_id, row]));

  return places.map((place): RecordEntry | RecordFailure => {
    if (place.kind === 'inbox') {
      const row = byID.get(place.row.message_id);

      invariant(row !== undefined, 'a log row selected in this transaction is missing');

      const value = scrubTextValue(
        parseTextValue(row, payloads.get(row.event_id)),
        options.scrubText,
      );

      const { sentBy, ...entry } = toRecordEntry(row, {
        readerID: options.readerID,
        value,
        start: 0,
        end: value?.text.length ?? 0,
      });

      const source =
        row.from_kind === 'self'
          ? { [options.lookup.participant.field]: place.thread.participantID }
          : sentBy;

      const origin = publicOrigins.get(row.from_id) ?? null;
      const namedOrigin = origin === null ? { feature: row.sender } : { thread: origin };
      const shownSource = row.from_kind === 'thread' ? namedOrigin : source;

      return {
        ...entry,
        ...(shownSource === undefined ? {} : { sentBy: shownSource }),
        ...(options.showsThread ? { threadID: place.thread.threadID } : {}),
      };
    }

    if (place.kind === 'failed-turn') {
      const { seq: _, participantID, ...failure } = place;

      return {
        ...failure,
        [options.lookup.participant.field]: participantID,
        failure: options.scrubText(place.failure),
        isCut: false,
      };
    }

    const value = scrubTextValue(texts.get(place.messageID) ?? null, options.scrubText);

    const {
      seq: _,
      threadID,
      kind: _kind,
      sourceMessageID: _sourceMessageID,
      ...placeFields
    } = place;

    return {
      ...placeFields,
      ...(options.showsThread ? { threadID } : {}),
      text: value?.text ?? null,
      ...(value?.pasted === undefined ? {} : { pasted: value.pasted }),
      ...(value?.fileIDs === undefined ? {} : { fileIDs: value.fileIDs }),
      isCut: false,
    };
  });
}

function hasForgottenSource(place: OrdinaryRecordPlace, forgotten: ReadonlySet<string>): boolean {
  return (
    place.kind === 'message' &&
    place.sourceMessageID !== undefined &&
    forgotten.has(place.sourceMessageID)
  );
}

function pickWholeEntry(entry: RecordEntry, start: number): WholeMessagePage {
  const page = pickTextPage(
    entry.text ?? '',
    start,
    (end) => Buffer.byteLength(JSON.stringify(pickEntrySlice(entry, start, end))),
    ENTRY_MAX_BYTES,
  );

  if (page.kind !== 'page') {
    return page;
  }

  return {
    kind: 'page',
    page: {
      entries: [pickEntrySlice(entry, start, page.end)],
      next: page.next === null ? null : `m${page.next}`,
    },
  };
}

function pickEntrySlice(
  entry: RecordEntry | RecordFailure,
  start: number,
  end: number,
): RecordEntry | RecordFailure {
  if ('kind' in entry) {
    return {
      ...entry,
      failure: entry.failure.slice(start, end),
      isCut: end < entry.failure.length,
    };
  }

  const { pasted, ...rest } = entry;
  const spans = pickShownSpans(pasted ?? [], start, end);

  return {
    ...rest,
    ...(spans.length === 0 ? {} : { pasted: spans }),
    text: entry.text?.slice(start, end) ?? null,
    isCut: end < (entry.text?.length ?? 0),
  };
}

function pickRanks(
  request: ReadRequest,
  options: RecordReadOptions,
  current: readonly OrdinaryRecordPlace[],
  inboxOnly: readonly Place[],
): ReadonlyMap<string, number> | null {
  const isMeaning = request.about !== undefined;

  if (isMeaning && options.vector.kind === 'none') {
    return null;
  }

  const query: Omit<SearchRequest, 'isVisible'> = {
    text: request.query ?? '',
    query: options.vector,
    isEveryWord: true,
    limit: Number.MAX_SAFE_INTEGER,
    minSimilarity: 0.3,
  };

  const sources = [
    { index: options.inboxSearch, places: inboxOnly },
    { index: options.lookup.search, places: current },
  ];

  const ranks = new Map<string, number>();

  for (const source of sources) {
    const ids = new Set(source.places.map((place) => pickMessageID(place)));

    if (ids.size === 0) {
      continue;
    }

    const found = source.index.readHits({ ...query, isVisible: (subject) => ids.has(subject.id) });

    if (isMeaning && (found.mode !== 'hybrid' || found.fallback !== undefined)) {
      return null;
    }

    for (const hit of found.hits) {
      const rank = isMeaning ? Math.round((hit.similarity ?? 0) * 1_000_000) : 0;

      ranks.set(hit.subject.id, rank);
    }
  }

  return ranks;
}

function isPast(cursor: RecordCursor, seq: number, rank: number, order: number): boolean {
  if (cursor.kind === 'page') {
    return order * (seq - cursor.seq) > 0;
  }

  return (
    cursor.kind !== 'found' ||
    rank < cursor.place.rank ||
    (rank === cursor.place.rank && seq < cursor.place.seq)
  );
}

function pickListEntry(entry: RecordEntry | RecordFailure): RecordEntry | RecordFailure {
  const text = 'kind' in entry ? entry.failure : (entry.text ?? '');

  const page = pickTextPage(
    text,
    0,
    (end) =>
      end > RECORD_CUT_AT
        ? Number.POSITIVE_INFINITY
        : Buffer.byteLength(JSON.stringify(pickEntrySlice(entry, 0, end))),
    ENTRY_MAX_BYTES,
  );

  const end = page.kind === 'page' ? page.end : 0;

  return pickEntrySlice(entry, 0, end);
}
