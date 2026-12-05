import type { KeyStoreTables, Log, LogTables, RecordKind } from '@heynixie/log/records';
import { readRecords, startRecordWake, subscribeToRecordCommits } from '@heynixie/log/records';
import { modelReplyVoidedCodec } from '@heynixie/models';
import type { SemanticSearch } from '../types';
import { defaultMinSimilarity } from '../utils/default-min-similarity';
import type { VectorIndex } from '../view/start-vector-index';
import { startVectorIndex } from '../view/start-vector-index';
import { readLastSequence } from './read-last-sequence';
import { measureIndexedEntryBytes, readIndexedText } from './read-log-page';
import { readLogStartHidden } from './read-log-start-hidden';
import type { LogRowFilter, LogRowKind, LogWordIndex } from './start-log-word-index';
import { startLogWordIndex } from './start-log-word-index';

// What each forget path tells the index, so no row outlives the key of its message.
export interface LogIndexErasure {
  // Removes the rows of the records at once, before their keys go.
  readonly removeRecords: (sequences: readonly number[]) => Promise<void>;

  // Removes every row of the thread at once.
  readonly removeThread: (thread: string) => Promise<void>;

  // Removes each row whose key is gone from the key store. A forget calls it once its keys went,
  // which also removes a row that a read of the record added before the forget began.
  readonly removeShredded: () => Promise<void>;
}

interface LogWordRead {
  readonly query: string;
  readonly filter: LogRowFilter;
  readonly before: number | null;
  readonly limit: number;
}

interface LogMeaningRead {
  readonly about: string;
  readonly filter: LogRowFilter;
}

// A message that a description matches, with its score in millionths of the similarity.
export interface LogMeaningMatch {
  readonly sequence: number;
  readonly score: number;
}

type LogMeaningResult =
  | { readonly status: 'found'; readonly matches: readonly LogMeaningMatch[] }
  | { readonly status: 'unavailable' }
  | { readonly status: 'building' }
  | { readonly status: 'failed' };

export interface LogBuildReport {
  readonly durationMs: number;
  readonly records: number;
  readonly phase: 'words' | 'meaning';
}

export interface LogIndex extends LogIndexErasure {
  // Whether the word index holds every readable message that the log held at start.
  readonly isReady: () => boolean;

  // Whether `about` can answer: an encoder is set and has encoded every message of the start build
  // and every message since.
  readonly isMeaningReady: () => boolean;

  // Whether the words of the query leave the word index nothing to match on.
  readonly isUnsearchable: (query: string) => boolean;

  readonly readWordMatches: (read: LogWordRead) => Promise<readonly number[]>;
  readonly readMeaningMatches: (read: LogMeaningRead) => Promise<LogMeaningResult>;

  // The most bytes that a held message's entry takes in a page of log.read, read without a
  // decrypt, or null when the index no longer holds the message.
  readonly readEntryBytes: (sequence: number) => Promise<number | null>;

  // The sequences of the rows, for a test that compares two indexes. Only a test build has it.
  readonly readRowSequences?: () => Promise<readonly number[]>;

  // The sequences that hold a vector, for a test that checks a forget. Only a test build has it.
  readonly readVectorSequences?: () => Promise<readonly number[]>;

  readonly stop: () => Promise<void>;
}

export interface LogIndexOptions {
  readonly log: Pick<Log, 'deploymentKey' | 'writer'>;
  readonly semanticSearch?: SemanticSearch | undefined;
  readonly onBuilt?: (report: LogBuildReport) => void;
  readonly onError?: (error: unknown) => void;
}

interface IndexState {
  readonly options: LogIndexOptions;
  readonly words: LogWordIndex;
  readonly vectors: VectorIndex | null;
  readonly abort: AbortController;
  isWordsReady: boolean;
  isMeaningReady: boolean;
  isStopped: boolean;

  // set once the encoder failed on a document, which leaves a message out of the meaning index
  readonly encoding: { hasFailed: boolean };
  tail: Promise<void>;

  // the records whose forget began, which the feed never adds again before their keys go
  readonly hiddenRecords: Set<number>;

  // for each thread whose forget began, the last sequence it held then
  readonly hiddenThreads: Map<string, number>;

  // the replies that a void in the log already took back, which the start build reads before it
  // adds any message, so a reply never shows between its batch and the batch of its void
  readonly voidedReplies: Set<number>;
  done: Promise<void>;
  meaningDone: Promise<void>;
}

// Starts both indexes and returns at once. One background feed reads every readable message in
// order and then each new commit, so the start build and the live updates are the same code. Both
// indexes stay in memory, because FTS5 on disk would keep a forgotten message's words.
export async function startLogIndex(options: LogIndexOptions): Promise<LogIndex> {
  const words = await startLogWordIndex(options.log.writer);

  const semantic = options.semanticSearch;
  const encoding = { hasFailed: false };

  const state: IndexState = {
    options,
    words,
    vectors:
      semantic === undefined
        ? null
        : startVectorIndex(semantic.encoder, (failure) => {
            encoding.hasFailed = true;

            semantic.onError(failure);
          }),
    abort: new AbortController(),
    isWordsReady: false,
    isMeaningReady: false,
    isStopped: false,
    encoding,
    tail: Promise.resolve(),
    hiddenRecords: new Set(),
    hiddenThreads: new Map(),
    voidedReplies: new Set(),
    done: Promise.resolve(),
    meaningDone: Promise.resolve(),
  };

  state.done = runFeedSafely(state);

  // stop runs once, so a later call finds the writer gone and detaches nothing
  const stopping: { pending: Promise<void> | null } = { pending: null };

  return {
    isReady: () => state.isWordsReady,
    isMeaningReady: () => state.isMeaningReady && !state.encoding.hasFailed,
    isUnsearchable: (query) => words.isUnsearchable(query),
    readWordMatches: (read) =>
      words.readMatches(read.query, { ...read.filter, before: read.before, limit: read.limit }),
    readMeaningMatches: (read) => readMeaningMatches(state, read),
    readEntryBytes: (sequence) => words.readEntryBytes(sequence),
    ...(NIXIE_TEST_BUILD
      ? {
          readRowSequences: async () => {
            const rows = await words.readKeyedRows();

            return rows.map((row) => row.sequence);
          },
          readVectorSequences: async () => {
            const matches = await state.vectors?.readMatches('probe', {
              limit: Number.POSITIVE_INFINITY,
              minSimilarity: Number.NEGATIVE_INFINITY,
            });

            return (matches ?? [])
              .map((match) => Number(match.itemID))
              .toSorted((first, second) => first - second);
          },
        }
      : {}),
    removeRecords: (sequences) =>
      enqueue(state, async () => {
        for (const sequence of sequences) {
          state.hiddenRecords.add(sequence);
        }

        await removeRows(state, sequences);
      }),
    removeThread: (thread) =>
      enqueue(state, async () => {
        const last = await readLastSequence(state.options.log);

        state.hiddenThreads.set(thread, last);

        const removed = await words.removeThread(thread);

        for (const sequence of removed) {
          state.vectors?.remove(String(sequence));
        }
      }),
    removeShredded: () => enqueue(state, () => removeShreddedRows(state)),
    stop: () => {
      stopping.pending ??= stopIndex(state);

      return stopping.pending;
    },
  };
}

async function runFeedSafely(state: IndexState): Promise<void> {
  try {
    await runFeed(state);
  } catch (error) {
    state.options.onError?.(error);
  }
}

const indexedKinds = ['owner_message', 'model.reply'] as const satisfies readonly (RecordKind &
  LogRowKind)[];

// The feed reads a void beside the messages, so a reply that was voided leaves the index.
const feedKinds = [...indexedKinds, modelReplyVoidedCodec.kind] as const;
const batchSize = 100;

async function runFeed(state: IndexState): Promise<void> {
  const log = state.options.log;
  const startedAt = performance.now();

  const wake = startRecordWake({
    subscribeToChanges: (onChange) =>
      subscribeToRecordCommits(log.writer, onChange, (commit) =>
        feedKinds.some((kind) => commit.kinds.has(kind)),
      ),
    signal: state.abort.signal,
  });

  const cursor = { after: 0 };
  let isCaughtUp = false;

  const hidden = await readLogStartHidden(log);

  for (const sequence of hidden.records) {
    state.hiddenRecords.add(sequence);
  }

  for (const [thread, last] of hidden.threads) {
    state.hiddenThreads.set(thread, last);
  }

  for (const sequence of hidden.voidedReplies) {
    state.voidedReplies.add(sequence);
  }

  // The start build encodes after the word pass, so the queue of encodings never holds the whole
  // log; a message that arrives once the words are ready encodes as it is added.
  await state.vectors?.rebuild([]);

  try {
    while (!state.isStopped) {
      wake.reset();

      const batch = await readRecords(log, {
        afterSequence: cursor.after,
        kinds: feedKinds,
        limit: batchSize,
      });

      await addBatch(state, batch);

      cursor.after = batch.at(-1)?.record.sequence ?? cursor.after;

      if (batch.length < batchSize) {
        if (!isCaughtUp) {
          isCaughtUp = true;

          await markWordsReady(state, startedAt);

          state.meaningDone = runMeaningPassSafely(state, cursor.after);
        }

        await wake.wait();
      }
    }
  } finally {
    wake.stop();
  }
}

async function addBatch(
  state: IndexState,
  batch: Awaited<ReturnType<typeof readRecords>>,
): Promise<void> {
  const rows = batch.flatMap((read) => {
    const text = readIndexedText(read.record);
    const entryBytes = measureIndexedEntryBytes(read.record);
    const thread = read.record.thread;

    return text === null ||
      entryBytes === null ||
      thread === null ||
      !isIndexedKind(read.record.kind)
      ? []
      : [{ sequence: read.record.sequence, thread, kind: read.record.kind, text, entryBytes }];
  });

  const voided = batch.flatMap((read) =>
    read.record.kind === modelReplyVoidedCodec.kind
      ? [modelReplyVoidedCodec.decode(read.record.payload).replySequence]
      : [],
  );

  if (rows.length === 0 && voided.length === 0) {
    return;
  }

  const keyIDs = await readKeyIDs(
    state.options.log,
    rows.map((row) => row.sequence),
  );

  const recordedAt = new Map(batch.map((read) => [read.record.sequence, read.record.recordedAt]));

  await enqueue(state, async () => {
    const live = await readLiveKeyIDs(state.options.log, [...keyIDs.values()]);

    const added = rows.flatMap((row) => {
      const keyID = keyIDs.get(row.sequence);
      const time = recordedAt.get(row.sequence);

      return keyID === undefined || time === undefined || !live.has(keyID) || isHidden(state, row)
        ? []
        : [{ ...row, keyID, recordedAt: time.getTime() }];
    });

    await state.words.add(added);

    if (state.isWordsReady) {
      for (const row of added) {
        state.vectors?.update({ itemID: String(row.sequence), text: row.text });
      }
    }

    await removeRows(state, voided);
  });
}

function isIndexedKind(kind: RecordKind): kind is LogRowKind {
  return kind === 'owner_message' || kind === 'model.reply';
}

async function readKeyIDs(
  log: Pick<Log, 'writer'>,
  sequences: readonly number[],
): Promise<ReadonlyMap<number, string>> {
  const rows = await log.writer.db
    .$extendTables<LogTables>()
    .selectFrom('records')
    .select(['sequence', 'key_id'])
    .where('sequence', 'in', sequences)
    .execute();

  return new Map(rows.flatMap((row) => (row.key_id === null ? [] : [[row.sequence, row.key_id]])));
}

// Every change to the rows runs in one queue, so a sweep never runs between a key check and the
// insert that follows it. A task that throws reaches its caller and leaves the queue running.
function enqueue(state: IndexState, task: () => Promise<void>): Promise<void> {
  const previous = state.tail;
  const settled = Promise.withResolvers<void>();

  state.tail = settled.promise;

  return runQueued(state, { previous, task, release: settled.resolve });
}

interface QueuedTask {
  readonly previous: Promise<void>;
  readonly task: () => Promise<void>;
  readonly release: () => void;
}

async function runQueued(state: IndexState, queued: QueuedTask): Promise<void> {
  await queued.previous;

  try {
    if (!state.isStopped) {
      await queued.task();
    }
  } finally {
    queued.release();
  }
}

const keyBatchSize = 500;

async function readLiveKeyIDs(
  log: Pick<Log, 'writer'>,
  keyIDs: readonly string[],
): Promise<ReadonlySet<string>> {
  const live = new Set<string>();

  for (let start = 0; start < keyIDs.length; start += keyBatchSize) {
    const rows = await log.writer.keys
      .$extendTables<KeyStoreTables>()
      .selectFrom('record_keys')
      .select('key_id')
      .where('key_id', 'in', keyIDs.slice(start, start + keyBatchSize))
      .execute();

    for (const row of rows) {
      live.add(row.key_id);
    }
  }

  return live;
}

// Whether a forget of the record or of its thread began, so its key may still be live while the
// record must stay out of the index.
interface HiddenCandidate {
  readonly sequence: number;
  readonly thread: string;
}

function isHidden(state: IndexState, row: HiddenCandidate): boolean {
  return (
    state.hiddenRecords.has(row.sequence) ||
    state.voidedReplies.has(row.sequence) ||
    row.sequence <= (state.hiddenThreads.get(row.thread) ?? 0)
  );
}

async function removeRows(state: IndexState, sequences: readonly number[]): Promise<void> {
  await state.words.remove(sequences);

  for (const sequence of sequences) {
    state.vectors?.remove(String(sequence));
  }
}

async function markWordsReady(state: IndexState, startedAt: number): Promise<void> {
  const records = await state.words.countRows();

  state.isWordsReady = true;

  state.options.onBuilt?.({
    durationMs: Math.round(performance.now() - startedAt),
    records,
    phase: 'words',
  });
}

async function runMeaningPassSafely(state: IndexState, through: number): Promise<void> {
  try {
    await runMeaningPass(state, through);
  } catch (error) {
    state.options.onError?.(error);
  }
}

// Encodes every message that the word pass read, in batches, so the queue of encodings stays small.
// A message written since the pass is already encoded by the feed, and a message removed since is
// skipped.
async function runMeaningPass(state: IndexState, through: number): Promise<void> {
  const vectors = state.vectors;

  if (vectors === null) {
    return;
  }

  const startedAt = performance.now();
  const log = state.options.log;
  let after = 0;
  let records = 0;

  while (!state.isStopped && after < through) {
    const batch = await readRecords(log, {
      afterSequence: after,
      beforeSequence: through + 1,
      kinds: indexedKinds,
      limit: batchSize,
    });

    if (batch.length === 0) {
      break;
    }

    records += await encodeBatch(state, vectors, batch);

    await vectors.waitForIdle();

    after = batch.at(-1)?.record.sequence ?? through;
  }

  if (state.isStopped || state.encoding.hasFailed) {
    return;
  }

  state.isMeaningReady = true;

  state.options.onBuilt?.({
    durationMs: Math.round(performance.now() - startedAt),
    records,
    phase: 'meaning',
  });
}

// Queues the encoding of each message of the batch that the word index still holds, and returns how
// many it queued.
async function encodeBatch(
  state: IndexState,
  vectors: VectorIndex,
  batch: Awaited<ReturnType<typeof readRecords>>,
): Promise<number> {
  const queued = { count: 0 };

  await enqueue(state, async () => {
    for (const read of batch) {
      const text = readIndexedText(read.record);

      const isHeld = await state.words.probeRow(read.record.sequence);

      if (text !== null && isHeld) {
        vectors.update({ itemID: String(read.record.sequence), text });

        queued.count += 1;
      }
    }
  });

  return queued.count;
}

async function readMeaningMatches(
  state: IndexState,
  read: LogMeaningRead,
): Promise<LogMeaningResult> {
  if (state.vectors === null) {
    return { status: 'unavailable' };
  }

  if (state.encoding.hasFailed) {
    return { status: 'failed' };
  }

  if (!state.isMeaningReady) {
    return { status: 'building' };
  }

  try {
    const matches = await state.vectors.readMatches(read.about, {
      limit: Number.POSITIVE_INFINITY,
      minSimilarity: defaultMinSimilarity,
    });

    if (matches === null) {
      return { status: 'building' };
    }

    const scores = new Map(
      matches.map((match) => [Number(match.itemID), toScore(match.similarity)]),
    );

    const passing = await state.words.readPassing([...scores.keys()], read.filter);

    return { status: 'found', matches: collectRankedMatches(passing, scores) };
  } catch (error) {
    state.options.onError?.(error);

    return { status: 'failed' };
  }
}

const scoreScale = 1_000_000;

function toScore(similarity: number): number {
  return Math.max(0, Math.round(similarity * scoreScale));
}

// The best score first, and the newest message first among equal scores, so a rebuilt index ranks
// the messages as the live one does whatever order their vectors were made in.
function collectRankedMatches(
  sequences: readonly number[],
  scores: ReadonlyMap<number, number>,
): readonly LogMeaningMatch[] {
  return sequences
    .map((sequence) => ({ sequence, score: scores.get(sequence) ?? 0 }))
    .toSorted((first, second) => second.score - first.score || second.sequence - first.sequence);
}

async function removeShreddedRows(state: IndexState): Promise<void> {
  const rows = await state.words.readKeyedRows();
  const live = await readLiveKeyIDs(state.options.log, [...new Set(rows.map((row) => row.keyID))]);

  const gone = rows.filter((row) => !live.has(row.keyID)).map((row) => row.sequence);

  await removeRows(state, gone);
}

async function stopIndex(state: IndexState): Promise<void> {
  state.isStopped = true;

  state.abort.abort();

  await state.done;
  await state.meaningDone;
  await state.tail;

  await state.vectors?.stop();
  await state.words.stop();
}
