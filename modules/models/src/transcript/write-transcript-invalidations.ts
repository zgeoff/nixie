import type {
  Definitions,
  KeyStoreTables,
  Log,
  LogTables,
  WriteTransaction,
} from '@heynixie/log/records';
import { removeKeyIDs, writeRecordsInTransaction } from '@heynixie/log/records';
import { modelSessionInvalidatedCodec } from '../session/model-session-invalidated-codec';
import { transcriptKeyKinds } from './constants';
import { modelTranscriptOpenedCodec } from './model-transcript-opened-codec';

export interface TranscriptInvalidationContext {
  readonly log: Log;
  readonly definitions: () => Definitions;
}

// Run it in the transaction that writes a forget's erasure.finished, so no step write lands between
// the read and the records. It gives the threads it invalidated.
export async function writeTranscriptInvalidations(
  context: TranscriptInvalidationContext,
  tx: WriteTransaction,
): Promise<readonly string[]> {
  const records = tx.$extendTables<LogTables>();

  const keyed = await records
    .selectFrom('records')
    .select(['thread', 'key_id'])
    .where('kind', 'in', transcriptKeyKinds)
    .where('thread', 'is not', null)
    .where('key_id', 'is not', null)
    .execute();

  const held = await readHeldKeyIDs(
    context.log,
    keyed.flatMap((row) => (row.key_id === null ? [] : [row.key_id])),
  );

  const marks = await records
    .selectFrom('records')
    .select(['thread', 'kind', (eb) => eb.fn.max('sequence').as('sequence')])
    .where('kind', 'in', [modelTranscriptOpenedCodec.kind, modelSessionInvalidatedCodec.kind])
    .where('thread', 'is not', null)
    .groupBy(['thread', 'kind'])
    .execute();

  const threads = collectInvalidatedThreads(
    keyed.flatMap((row) =>
      row.thread !== null && row.key_id !== null && held.has(row.key_id) ? [row.thread] : [],
    ),
    marks.flatMap((mark) =>
      mark.thread === null
        ? []
        : [{ thread: mark.thread, kind: mark.kind, sequence: mark.sequence }],
    ),
  );

  if (held.size > 0) {
    await removeKeyIDs(context.log, [...held]);
  }

  const definitions = context.definitions();

  await writeRecordsInTransaction(
    tx,
    context.log,
    threads.map((thread) => ({
      kind: modelSessionInvalidatedCodec.kind,
      definitions,
      thread,
      payload: modelSessionInvalidatedCodec.encode({ scope: 'transcript' }),
    })),
  );

  return threads;
}

// SQLite caps the parameters of one statement.
const chunkSize = 500;

async function readHeldKeyIDs(
  log: Pick<Log, 'writer'>,
  keyIDs: readonly string[],
): Promise<ReadonlySet<string>> {
  const keys = log.writer.keys.$extendTables<KeyStoreTables>();

  const held = new Set<string>();

  for (let start = 0; start < keyIDs.length; start += chunkSize) {
    const rows = await keys
      .selectFrom('record_keys')
      .select('key_id')
      .where('key_id', 'in', keyIDs.slice(start, start + chunkSize))
      .execute();

    for (const row of rows) {
      held.add(row.key_id);
    }
  }

  return held;
}

interface KindMark {
  readonly thread: string;
  readonly kind: string;
  readonly sequence: number;
}

// Each thread that holds a transcript key, and each whose newest opening has no newer
// invalidation: the key store commits before the records, so a finish that failed after its
// removal left that thread with no key and no invalidation.
function collectInvalidatedThreads(
  keyedThreads: readonly string[],
  marks: readonly KindMark[],
): readonly string[] {
  const newest = new Map<string, { opened: number; invalidated: number }>();

  for (const mark of marks) {
    const entry = newest.get(mark.thread) ?? { opened: 0, invalidated: 0 };

    if (mark.kind === modelTranscriptOpenedCodec.kind) {
      entry.opened = Math.max(entry.opened, mark.sequence);
    } else {
      entry.invalidated = Math.max(entry.invalidated, mark.sequence);
    }

    newest.set(mark.thread, entry);
  }

  const live = [...newest.entries()].flatMap(([thread, entry]) =>
    entry.opened > entry.invalidated ? [thread] : [],
  );

  return [...new Set([...keyedThreads, ...live])];
}
