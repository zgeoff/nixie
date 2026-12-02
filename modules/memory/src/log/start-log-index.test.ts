import { expect, test } from 'bun:test';
import { removeTestRecordKey } from '@heynixie/log/test-utils';
import { waitFor } from '@zgeoff/testing';
import type { KyselyPlugin } from 'kysely';
import invariant from 'tiny-invariant';
import {
  readLogIndexRows,
  readLogIndexVectors,
  seedBegunConversationErasure,
  seedBegunRecordErasurePurge,
  startTestMemory,
  waitForLogIndex,
} from '../test-utils';
import { buildStubSemanticSearch } from '../test-utils/build-stub-semantic-search';
import { writeOwnerMessageRecord } from '../test-utils/write-owner-message-record';
import { writeReplyRecord } from '../test-utils/write-reply-record';
import { writeReplyVoidedRecord } from '../test-utils/write-reply-voided-record';
import type { LogIndex, LogIndexOptions } from './start-log-index';
import { startLogIndex } from './start-log-index';

async function setupTest() {
  const memory = await startTestMemory();

  const reports: { phase: string; records: number }[] = [];

  const startIndex = async (options: Partial<LogIndexOptions> = {}): Promise<LogIndex> => {
    const index = await startLogIndex({
      log: memory.log,
      semanticSearch: buildStubSemanticSearch([
        ['loaf', 'bakery', 'bread'],
        ['engine', 'garage', 'car'],
      ]),
      onBuilt: (report) => {
        reports.push({ phase: report.phase, records: report.records });
      },
      ...options,
    });

    memory.defer(() => index.stop());

    return index;
  };

  const writeOwner = (text: string, thread = 'conversation') =>
    writeOwnerMessageRecord(memory.log, { thread, text, spans: [] });

  const filter = {
    thread: 'conversation',
    kinds: ['owner_message', 'model.reply'],
    from: null,
    to: null,
  } as const;

  const readWords = (index: LogIndex, query: string) =>
    index.readWordMatches({ query, filter, before: null, limit: 50 });

  const readMeaning = async (index: LogIndex, about: string) => {
    const found = await index.readMeaningMatches({ about, filter });

    invariant(found.status === 'found', 'the meaning index answered');

    return found.matches.map((match) => match.sequence);
  };

  return { ...memory, reports, startIndex, writeOwner, filter, readWords, readMeaning };
}

test('it builds from the log and reports the duration and count of each half', async () => {
  const ctx = await setupTest();

  await ctx.writeOwner('The loaf came out golden');

  await writeReplyRecord(ctx.log, 'The garage smells of engine oil');

  const index = await ctx.startIndex();

  await waitForLogIndex(index, 'words');
  await waitForLogIndex(index, 'meaning');

  expect(ctx.reports).toStrictEqual([
    { phase: 'words', records: 2 },
    { phase: 'meaning', records: 2 },
  ]);
});

test('it finds each message that holds every word of the query, newest first', async () => {
  const ctx = await setupTest();
  const first = await ctx.writeOwner('Blue paint for the shed');
  const second = await writeReplyRecord(ctx.log, 'The shed wants blue paint soon');

  await ctx.writeOwner('Green paint for the fence');

  const index = await ctx.startIndex();

  await waitForLogIndex(index, 'words');

  const found = await ctx.readWords(index, 'blue paint');

  expect(found).toStrictEqual([second, first]);
});

test('it adds a message that is written after the build', async () => {
  const ctx = await setupTest();
  const index = await ctx.startIndex();

  await waitForLogIndex(index, 'words');

  const sequence = await ctx.writeOwner('Remember the lantern festival');

  await waitFor(async () => {
    const found = await ctx.readWords(index, 'lantern');

    expect(found).toStrictEqual([sequence]);
  });
});

test('it ranks a message that shares no word with the description by its meaning', async () => {
  const ctx = await setupTest();
  const bread = await ctx.writeOwner('The loaf came out golden');

  await ctx.writeOwner('The engine needs a new belt');

  const index = await ctx.startIndex();

  await waitForLogIndex(index, 'meaning');

  const found = await ctx.readMeaning(index, 'a trip to the bakery');

  expect(found).toStrictEqual([bread]);
});

test('it ranks the closer description first, and the newest message first among equal scores', async () => {
  const ctx = await setupTest();
  const older = await ctx.writeOwner('The loaf of the old days');
  const mixed = await ctx.writeOwner('The loaf waits in the garage');
  const newer = await ctx.writeOwner('The loaf of the new days');
  const index = await ctx.startIndex();

  await waitForLogIndex(index, 'meaning');

  const found = await ctx.readMeaning(index, 'a trip to the bakery');

  expect(found).toStrictEqual([newer, older, mixed]);
});

test('it ranks a message that is written after the build as the rebuilt index does', async () => {
  const ctx = await setupTest();

  await ctx.writeOwner('The loaf of the old days');

  const live = await ctx.startIndex();

  await waitForLogIndex(live, 'meaning');

  const written = await ctx.writeOwner('The loaf of the new days');

  await waitFor(async () => {
    const found = await ctx.readMeaning(live, 'bakery');

    expect(found).toContain(written);
  });

  const rebuilt = await ctx.startIndex();

  await waitForLogIndex(rebuilt, 'meaning');

  const fromRebuilt = await ctx.readMeaning(rebuilt, 'bakery');
  const fromLive = await ctx.readMeaning(live, 'bakery');

  expect(fromRebuilt).toStrictEqual(fromLive);
});

test('it says the meaning index is building until the start build ends', async () => {
  const ctx = await setupTest();
  const index = await ctx.startIndex();
  const found = await index.readMeaningMatches({ about: 'bakery', filter: ctx.filter });

  expect(found).toStrictEqual({ status: 'building' });
});

test('it has no meaning index without an encoder', async () => {
  const ctx = await setupTest();
  const index = await ctx.startIndex({ semanticSearch: undefined });
  const found = await index.readMeaningMatches({ about: 'bakery', filter: ctx.filter });

  expect(found).toStrictEqual({ status: 'unavailable' });
});

test('it gives the same rows and results when it is rebuilt from the log as when it ran live', async () => {
  const ctx = await setupTest();
  const live = await ctx.startIndex();

  await waitForLogIndex(live, 'meaning');

  await ctx.writeOwner('The loaf came out golden');

  await writeReplyRecord(ctx.log, 'Take the car to the garage');

  const forgotten = await ctx.writeOwner('The engine rattles at night');
  const last = await ctx.writeOwner('A second loaf is cooling', 'task-other');

  await removeTestRecordKey(ctx.log, forgotten);

  await waitFor(async () => {
    const rows = await readLogIndexRows(live);

    expect(rows).toContain(last);
  });

  await live.removeShredded();

  const rebuilt = await ctx.startIndex();

  await waitForLogIndex(rebuilt, 'meaning');

  const compare = async (index: LogIndex) => ({
    rows: await readLogIndexRows(index),
    words: await ctx.readWords(index, 'loaf'),
    meaning: await index.readMeaningMatches({ about: 'a trip to the bakery', filter: ctx.filter }),
  });

  const fromLive = await compare(live);
  const fromLog = await compare(rebuilt);

  expect(fromLog).toStrictEqual(fromLive);
});

test('it never indexes a message whose key is gone', async () => {
  const ctx = await setupTest();
  const sequence = await ctx.writeOwner('The secret of the loaf');

  await removeTestRecordKey(ctx.log, sequence);

  const index = await ctx.startIndex();

  await waitForLogIndex(index, 'words');

  const rows = await readLogIndexRows(index);

  expect(rows).toStrictEqual([]);
});

test('it removes the rows of a message that is forgotten', async () => {
  const ctx = await setupTest();
  const kept = await ctx.writeOwner('The loaf stays');
  const forgotten = await ctx.writeOwner('The loaf goes');
  const index = await ctx.startIndex();

  await waitForLogIndex(index, 'meaning');

  await index.removeRecords([forgotten]);

  const words = await ctx.readWords(index, 'loaf');
  const meaning = await ctx.readMeaning(index, 'bakery');
  const vectors = await readLogIndexVectors(index);

  expect({ words, meaning, vectors }).toStrictEqual({
    words: [kept],
    meaning: [kept],
    vectors: [kept],
  });
});

test('it removes every row and vector of a thread', async () => {
  const ctx = await setupTest();
  const other = await ctx.writeOwner('The loaf of the other task', 'task-other');

  await ctx.writeOwner('The loaf of the conversation');

  const index = await ctx.startIndex();

  await waitForLogIndex(index, 'meaning');

  await index.removeThread('conversation');

  const rows = await readLogIndexRows(index);
  const vectors = await readLogIndexVectors(index);

  expect({ rows, vectors }).toStrictEqual({ rows: [other], vectors: [other] });
});

test('it never adds a message back whose forget began while the index was starting', async () => {
  const ctx = await setupTest();
  const kept = await ctx.writeOwner('The loaf stays');
  const forgotten = await ctx.writeOwner('The loaf goes');
  const index = await ctx.startIndex();

  await index.removeRecords([forgotten]);

  await waitForLogIndex(index, 'meaning');

  const rows = await readLogIndexRows(index);
  const vectors = await readLogIndexVectors(index);

  expect({ rows, vectors }).toStrictEqual({ rows: [kept], vectors: [kept] });
});

test('it never adds a message back of a thread whose forget began while the index was starting, and indexes the thread after it', async () => {
  const ctx = await setupTest();
  const other = await ctx.writeOwner('The loaf of the other task', 'task-other');

  await ctx.writeOwner('The loaf of the conversation');

  const index = await ctx.startIndex();

  await index.removeThread('conversation');

  await waitForLogIndex(index, 'meaning');

  const later = await ctx.writeOwner('The loaf after the reset');

  await waitFor(async () => {
    const found = await readLogIndexRows(index);

    expect(found).toStrictEqual([other, later]);
  });
});

test('it leaves out a reply that was voided before the index started', async () => {
  const ctx = await setupTest();
  const voided = await writeReplyRecord(ctx.log, 'The loaf is lost');
  const kept = await writeReplyRecord(ctx.log, 'The loaf is found');

  await writeReplyVoidedRecord(ctx.log, voided);

  const index = await ctx.startIndex();

  await waitForLogIndex(index, 'meaning');

  const rows = await readLogIndexRows(index);
  const vectors = await readLogIndexVectors(index);

  expect({ rows, vectors }).toStrictEqual({ rows: [kept], vectors: [kept] });
});

test('it keeps a message out of the index when its record forget began before the index started', async () => {
  const ctx = await setupTest();
  const kept = await ctx.writeOwner('The loaf stays');
  const forgotten = await ctx.writeOwner('The loaf goes');

  await seedBegunRecordErasurePurge(ctx.log, { recordSequence: forgotten, itemIDs: [] });

  const index = await ctx.startIndex();

  await waitForLogIndex(index, 'meaning');

  const rows = await readLogIndexRows(index);
  const vectors = await readLogIndexVectors(index);

  expect({ rows, vectors }).toStrictEqual({ rows: [kept], vectors: [kept] });
});

test('it keeps the messages of the conversation out of the index when its reset began before the index started', async () => {
  const ctx = await setupTest();
  const other = await ctx.writeOwner('The loaf of the other task', 'task-other');

  await ctx.writeOwner('The loaf of the conversation');

  await seedBegunConversationErasure(ctx.log, 'conversation');

  const index = await ctx.startIndex();

  await waitForLogIndex(index, 'meaning');

  const rows = await readLogIndexRows(index);
  const vectors = await readLogIndexVectors(index);

  expect({ rows, vectors }).toStrictEqual({ rows: [other], vectors: [other] });
});

test('it never shows a reply between the batch that holds it and the later batch that holds its void', async () => {
  const ctx = await setupTest();
  const voided = await writeReplyRecord(ctx.log, 'The loaf is lost');

  for (let count = 0; count < 120; count += 1) {
    await ctx.writeOwner(`The loaf of the day ${String(count)}`);
  }

  await writeReplyVoidedRecord(ctx.log, voided);

  const holder: { index: LogIndex | null } = { index: null };
  const snapshots: (readonly number[])[] = [];

  const readSnapshotPlugin: KyselyPlugin = {
    transformQuery: (args) => args.node,
    transformResult: async (args) => {
      const isVoidRead = args.result.rows.some(
        (row) => typeof row === 'object' && row !== null && row['kind'] === 'model.reply_voided',
      );

      if (isVoidRead && holder.index !== null) {
        const rows = await readLogIndexRows(holder.index);

        snapshots.push(rows);
      }

      return args.result;
    },
  };

  const watchedLog = {
    ...ctx.log,
    writer: { ...ctx.log.writer, db: ctx.log.writer.db.withPlugin(readSnapshotPlugin) },
  };

  const index = await ctx.startIndex({ log: watchedLog });

  holder.index = index;

  await waitForLogIndex(index, 'meaning');

  const everSeen = snapshots.flat();

  expect(snapshots.length).toBeGreaterThan(0);
  expect(everSeen).not.toContain(voided);
});

test('it removes a reply that is voided after the index read it', async () => {
  const ctx = await setupTest();
  const reply = await writeReplyRecord(ctx.log, 'The loaf is lost');
  const index = await ctx.startIndex();

  await waitForLogIndex(index, 'meaning');
  await writeReplyVoidedRecord(ctx.log, reply);

  await waitFor(async () => {
    const rows = await readLogIndexRows(index);
    const vectors = await readLogIndexVectors(index);

    expect({ rows, vectors }).toStrictEqual({ rows: [], vectors: [] });
  });
});

test('it removes the row of a message whose key went after the index read it', async () => {
  const ctx = await setupTest();
  const sequence = await ctx.writeOwner('The loaf of the old days');
  const index = await ctx.startIndex();

  await waitForLogIndex(index, 'meaning');
  await removeTestRecordKey(ctx.log, sequence);

  await index.removeShredded();

  const words = await ctx.readWords(index, 'loaf');
  const vectors = await readLogIndexVectors(index);

  expect({ words, vectors }).toStrictEqual({ words: [], vectors: [] });
});

test('it matches every word of the query, function words too', async () => {
  const ctx = await setupTest();
  const before = await ctx.writeOwner('Read the book before dawn');

  await ctx.writeOwner('Read the book after dawn');

  const index = await ctx.startIndex();

  await waitForLogIndex(index, 'words');

  const found = await ctx.readWords(index, 'book before dawn');

  expect(found).toStrictEqual([before]);
});

test('it finds a query made only of function words', async () => {
  const ctx = await setupTest();
  const sequence = await ctx.writeOwner('To be or not to be');

  await ctx.writeOwner('Tea at four');

  const index = await ctx.startIndex();

  await waitForLogIndex(index, 'words');

  const found = await ctx.readWords(index, 'to be or not');

  expect(found).toStrictEqual([sequence]);
});

test('it leaves a query with no word in it to the scan', async () => {
  const ctx = await setupTest();
  const index = await ctx.startIndex();

  expect(index.isUnsearchable('?! ...')).toBe(true);
});

test('it reports the meaning index as failed when a document does not encode', async () => {
  const ctx = await setupTest();

  await ctx.writeOwner('The loaf came out golden');

  const semanticSearch = buildStubSemanticSearch(
    [['loaf', 'bakery']],
    undefined,
    new Error('document encoding failed'),
  );

  const index = await ctx.startIndex({ semanticSearch });

  await waitForLogIndex(index, 'words');

  const status = await waitFor(async () => {
    const found = await index.readMeaningMatches({ about: 'bakery', filter: ctx.filter });

    expect(found.status).not.toBe('building');

    return found.status;
  });

  expect({ status, isMeaningReady: index.isMeaningReady() }).toStrictEqual({
    status: 'failed',
    isMeaningReady: false,
  });
});
