import { expect, onTestFinished, test } from 'bun:test';
import { removeTestRecordKey } from '@heynixie/log/test-utils';
import { waitFor } from '@zgeoff/testing';
import { startTestMemory } from '../test-utils';
import { buildStubSemanticSearch } from '../test-utils/build-stub-semantic-search';
import { writeOwnerMessageRecord } from '../test-utils/write-owner-message-record';
import { writeReplyRecord } from '../test-utils/write-reply-record';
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

    onTestFinished(() => index.stop());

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

  return { ...memory, reports, startIndex, writeOwner, filter, readWords };
}

test('it builds from the log and reports the duration and count of each half', async () => {
  const ctx = await setupTest();

  await ctx.writeOwner('The loaf came out golden');

  await writeReplyRecord(ctx.log, 'The garage smells of engine oil');

  const index = await ctx.startIndex();

  await index.waitForWords();
  await index.waitForMeaning();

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

  await index.waitForWords();

  const found = await ctx.readWords(index, 'blue paint');

  expect(found).toStrictEqual([second, first]);
});

test('it adds a message that is written after the build', async () => {
  const ctx = await setupTest();
  const index = await ctx.startIndex();

  await index.waitForWords();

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

  await index.waitForMeaning();

  const found = await index.readMeaningMatches({
    about: 'a trip to the bakery',
    filter: ctx.filter,
  });

  expect(found).toStrictEqual({ status: 'found', sequences: [bread] });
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

  await live.waitForMeaning();
  await ctx.writeOwner('The loaf came out golden');

  await writeReplyRecord(ctx.log, 'Take the car to the garage');

  const forgotten = await ctx.writeOwner('The engine rattles at night');
  const last = await ctx.writeOwner('A second loaf is cooling', 'task-other');

  await removeTestRecordKey(ctx.log, forgotten);

  await waitFor(async () => {
    const rows = await live.readRowSequences();

    expect(rows).toContain(last);
  });

  await live.removeShredded();

  const rebuilt = await ctx.startIndex();

  await rebuilt.waitForMeaning();

  const compare = async (index: LogIndex) => ({
    rows: await index.readRowSequences(),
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

  await index.waitForWords();

  const rows = await index.readRowSequences();

  expect(rows).toStrictEqual([]);
});

test('it removes the rows of a message that is forgotten', async () => {
  const ctx = await setupTest();
  const kept = await ctx.writeOwner('The loaf stays');
  const forgotten = await ctx.writeOwner('The loaf goes');
  const index = await ctx.startIndex();

  await index.waitForMeaning();
  await index.removeRecords([forgotten]);

  const words = await ctx.readWords(index, 'loaf');
  const meaning = await index.readMeaningMatches({ about: 'bakery', filter: ctx.filter });

  expect({ words, meaning }).toStrictEqual({
    words: [kept],
    meaning: { status: 'found', sequences: [kept] },
  });
});

test('it removes every row of a thread', async () => {
  const ctx = await setupTest();
  const other = await ctx.writeOwner('The loaf of the other task', 'task-other');

  await ctx.writeOwner('The loaf of the conversation');

  const index = await ctx.startIndex();

  await index.waitForMeaning();
  await index.removeThread('conversation');

  const rows = await index.readRowSequences();

  expect(rows).toStrictEqual([other]);
});

test('it removes the row of a message whose key went after the index read it', async () => {
  const ctx = await setupTest();
  const sequence = await ctx.writeOwner('The loaf of the old days');
  const index = await ctx.startIndex();

  await index.waitForMeaning();

  await removeTestRecordKey(ctx.log, sequence);

  await index.removeShredded();

  const words = await ctx.readWords(index, 'loaf');
  const meaning = await index.readMeaningMatches({ about: 'bakery', filter: ctx.filter });

  expect({ words, meaning }).toStrictEqual({
    words: [],
    meaning: { status: 'found', sequences: [] },
  });
});

test('it leaves a query of words that the index drops to the scan', async () => {
  const ctx = await setupTest();
  const index = await ctx.startIndex();

  expect(index.isUnsearchable('the of and')).toBe(true);
});
