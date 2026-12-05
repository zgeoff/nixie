import type {
  CommitFilter,
  Log,
  RecordKind,
  RecordWithChanges,
  SubscribeToChanges,
} from '../types';
import { readRecords } from './read-records';
import type { RecordWake } from './start-record-wake';
import { startRecordWake } from './start-record-wake';
import { subscribeToRecordCommits } from './subscribe-to-record-commits';

export interface SubscribeToRecordsOptions {
  readonly afterSequence: number;
  readonly thread?: string;
  readonly signal?: AbortSignal;

  // The kinds the reader acts on. A commit that wrote none of them wakes no read, and the reader
  // gets its other records with the next read that one of them wakes.
  readonly actsOn?: (kind: RecordKind) => boolean;

  readonly subscribeToChanges?: SubscribeToChanges;
}

const BATCH_SIZE = 100;

export async function* subscribeToRecords(
  log: Pick<Log, 'deploymentKey' | 'writer'>,
  options: SubscribeToRecordsOptions,
): AsyncGenerator<RecordWithChanges, void, undefined> {
  const wake = startRecordWake({
    subscribeToChanges:
      options.subscribeToChanges ??
      ((onChange) => subscribeToRecordCommits(log.writer, onChange, buildReadFilter(options))),
    ...(options.signal === undefined ? {} : { signal: options.signal }),
  });

  const cursor = { after: options.afterSequence };

  try {
    while (options.signal?.aborted !== true) {
      const batch = await readNextBatch(log, wake, { ...options, afterSequence: cursor.after });

      yield* batch;
      cursor.after = batch.at(-1)?.record.sequence ?? cursor.after;

      if (batch.length < BATCH_SIZE) {
        await wake.wait();
      }
    }
  } finally {
    wake.stop();
  }
}

// A read by thread finds records only in that thread, so a commit to other threads wakes none.
function buildReadFilter(options: SubscribeToRecordsOptions): CommitFilter {
  const thread = options.thread;
  const actsOn = options.actsOn;

  return (commit) =>
    (thread === undefined || commit.threads.has(thread)) &&
    (actsOn === undefined || [...commit.kinds].some((kind) => actsOn(kind)));
}

function readNextBatch(
  log: Pick<Log, 'deploymentKey' | 'writer'>,
  wake: RecordWake,
  options: SubscribeToRecordsOptions,
): Promise<readonly RecordWithChanges[]> {
  wake.reset();

  return readRecords(log, {
    afterSequence: options.afterSequence,
    limit: BATCH_SIZE,
    ...(options.thread === undefined ? {} : { thread: options.thread }),
  });
}
