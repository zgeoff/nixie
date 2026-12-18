import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { done } from '../../authoring/done.ts';
import { defineFeature } from '../../feature-kit/define-feature.ts';
import { startTestHost } from '../../test-utils/start-test-host.ts';
import type { PolicyInput, Ruling } from '../../types.ts';
import { runTestWebRound } from '../test-utils/run-test-web-round.ts';

interface ShelfTables {
  readonly shelf_books: { book_id: string };
}

async function setupTest() {
  const kit = defineFeature<ShelfTables>()({
    name: 'shelf',
    subjects: { book: { shortIDPrefix: 'k' } },
    migrations: [
      {
        name: 'create-books',
        up: (db) =>
          db.schema
            .createTable('shelf_books')
            .addColumn('book_id', 'text', (column) => column.primaryKey())
            .execute(),
      },
    ],
  });

  const lend = kit.operation({
    description: 'Marks a book as lent.',
    input: z.object({ title: z.string().min(1) }),
    output: z.object({ bookID: z.string() }),
    impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
    describe: (input) => ({ sentence: `Lend ${input.title}.`, fields: [] }),
    apply: async (tx, input) => {
      const book = tx.newSubject('shelf.book');

      await tx.append({ kind: 'shelf.book-lent', subject: book, payload: { title: input.title } });

      return done({ bookID: book.id });
    },
  });

  const count = kit.operation({
    description: 'Counts the books on the shelf.',
    input: z.object({ title: z.string(), fail: z.boolean().optional() }),
    output: z.object({ books: z.number() }),
    impact: () => ({ changesData: false, undoable: true, destinations: [], widensAccess: false }),
    describe: (input) => ({ sentence: `Count the books for ${input.title}.`, fields: [] }),
    apply: async (tx, input) => {
      invariant(input.fail !== true, 'the shelf fell over');

      const rows = await tx.db.selectFrom('shelf_books').select('book_id').execute();

      return done({ books: rows.length });
    },
  });

  const shelf = kit.feature({
    operations: { 'shelf.lend': lend, 'shelf.count': count },
    projections: [
      kit.projection({
        name: 'books',
        version: '1',
        kinds: ['shelf.book-lent'],
        reset: async (db) => {
          await db.deleteFrom('shelf_books').execute();
        },
        apply: async (db, event) => {
          await db.insertInto('shelf_books').values({ book_id: event.subject.id }).execute();
        },
        forget: async (db, event) => {
          await db.deleteFrom('shelf_books').where('book_id', '=', event.subject.id).execute();
        },
      }),
    ],
  });

  const judged: PolicyInput[] = [];

  // A title starting with "ask" waits on a question, and one starting with "deny" is refused.
  const policy = (_wired: unknown, input: PolicyInput): Promise<Ruling> => {
    judged.push(input);

    const parsed = z.object({ title: z.string() }).safeParse(input.input);
    const title = parsed.success && input.check.kind === 'new' ? parsed.data.title : '';
    const asks = title.startsWith('ask') ? 'ask' : 'allow';
    const kind = title.startsWith('deny') ? 'deny' : asks;

    return Promise.resolve({ kind, reason: { text: `ruled on ${input.operation}`, credits: [] } });
  };

  const host = await startTestHost({ features: [shelf], policy, startMs: 2_000_000 });

  return {
    host,
    capability: host.capability(),
    view: host.capability(undefined, { inspection: true }),
  };
}

test('it lists an action with its rulings, reads and result kind', async () => {
  const ctx = await setupTest();
  const lent = await ctx.capability.act('shelf.lend', { title: 'Dune' });

  invariant(lent.kind === 'done', `the policy allows lending, got ${JSON.stringify(lent)}`);

  const activity = await ctx.capability.act('kernel.activity', {});

  const record = activity.kind === 'done' ? activity.value.records[0] : null;

  expect(record).toStrictEqual({
    id: lent.actionID,
    shortID: expect.any(String),
    operation: 'shelf.lend',
    account: { sentence: 'Lend Dune.', fields: [] },
    actorID: 'owner',
    cause: [],
    atMs: 2_000_000,
    rulings: [
      {
        check: 'new',
        phase: 'before-prepare',
        ruling: { kind: 'allow', reason: { text: 'ruled on shelf.lend', credits: [] } },
        atMs: 2_000_000,
      },
      {
        check: 'new',
        phase: 'commit',
        ruling: { kind: 'allow', reason: { text: 'ruled on shelf.lend', credits: [] } },
        atMs: 2_000_000,
      },
    ],
    reads: [],
    sources: [{ type: 'shelf.book', id: lent.value.bookID }],
    result: 'done',
    sends: [],
  });
});

test('it lists a denied action with the reason it was denied', async () => {
  const ctx = await setupTest();

  await ctx.capability.act('shelf.lend', { title: 'deny Emma' });

  const activity = await ctx.capability.act('kernel.activity', {});

  const listed =
    activity.kind === 'done'
      ? activity.value.records.map((record) => [
          record.operation,
          record.result,
          record.rulings.length,
        ])
      : null;

  expect(listed).toStrictEqual([['shelf.lend', 'denied', 1]]);
});

test('it lists an action again once its result changes, and a read made without inspection', async () => {
  const ctx = await setupTest();
  const asked = await ctx.capability.act('shelf.lend', { title: 'ask Persuasion' });

  invariant(asked.kind === 'asked', 'the policy asks for this title');

  const first = await ctx.capability.act('kernel.activity', {});

  invariant(first.kind === 'done', 'activity reads');

  await ctx.capability.act('kernel.answer', {
    questionID: asked.questionID,
    choice: 'reject',
    seenDescriptionVersion: null,
  });

  const later = await ctx.capability.act('kernel.activity', { afterSeq: first.value.nextAfterSeq });

  const listed =
    later.kind === 'done'
      ? later.value.records.map((record) => [record.operation, record.result])
      : null;

  expect(listed).toStrictEqual([
    ['kernel.activity', 'done'],
    ['shelf.lend', 'rejected'],
    ['kernel.answer', 'done'],
  ]);
});

test('it pages by the cursor it returns', async () => {
  const ctx = await setupTest();

  await ctx.capability.act('shelf.lend', { title: 'Dune' });
  await ctx.capability.act('shelf.lend', { title: 'Emma' });
  await ctx.capability.act('shelf.lend', { title: 'Ulysses' });

  const first = await ctx.capability.act('kernel.activity', { limit: 2 });

  invariant(first.kind === 'done', 'activity reads');

  const second = await ctx.capability.act('kernel.activity', {
    afterSeq: first.value.nextAfterSeq,
    limit: 2,
  });

  const pages = [first, second].map((page) =>
    page.kind === 'done' ? [page.value.records.length, page.value.hasMore] : null,
  );

  expect(pages).toStrictEqual([
    [2, true],
    [2, false],
  ]);
});

test('it keeps the cursor when nothing new has settled since', async () => {
  const ctx = await setupTest();

  await ctx.capability.act('shelf.lend', { title: 'Dune' });

  const first = await ctx.capability.act('kernel.activity', {});

  invariant(first.kind === 'done', 'activity reads');

  const later = await ctx.capability.act('kernel.activity', { afterSeq: 1_000_000 });

  const page = later.kind === 'done' ? later.value : null;

  expect(page).toStrictEqual({
    records: [],
    nextAfterSeq: 1_000_000,
    nextBeforeSeq: null,
    hasMore: false,
  });
});

test('it leaves out the reads a capability makes as inspection', async () => {
  const ctx = await setupTest();

  await ctx.view.act('shelf.count', { title: 'Dune' });
  await ctx.capability.act('shelf.lend', { title: 'Dune' });

  const activity = await ctx.view.act('kernel.activity', {});

  const listed =
    activity.kind === 'done' ? activity.value.records.map((record) => record.operation) : null;

  expect(listed).toStrictEqual(['shelf.lend']);
});

test.each([
  ['denies', 'deny Emma', 'denied'],
  ['asks about', 'ask Emma', 'asked'],
])('it lists an inspection read the policy %s', async (_name, title, result) => {
  const ctx = await setupTest();

  await ctx.view.act('shelf.count', { title });

  const activity = await ctx.view.act('kernel.activity', {});

  const listed =
    activity.kind === 'done'
      ? activity.value.records.map((record) => [record.operation, record.result])
      : null;

  expect(listed).toStrictEqual([['shelf.count', result]]);
});

test('it lists an inspection read that fails', async () => {
  const ctx = await setupTest();

  await ctx.view.act('shelf.count', { title: 'Dune', fail: true });

  const activity = await ctx.view.act('kernel.activity', {});

  const listed =
    activity.kind === 'done'
      ? activity.value.records.map((record) => [record.operation, record.result])
      : null;

  expect(listed).toStrictEqual([['shelf.count', 'failed']]);
});

test('it lists a change made through an inspection capability', async () => {
  const ctx = await setupTest();

  await ctx.view.act('shelf.lend', { title: 'Dune' });

  const activity = await ctx.view.act('kernel.activity', {});

  const listed =
    activity.kind === 'done'
      ? activity.value.records.map((record) => [record.operation, record.result])
      : null;

  expect(listed).toStrictEqual([['shelf.lend', 'done']]);
});

test('it gives a web session that reads activity as inspection no feedback once it has caught up', async () => {
  const ctx = await setupTest();

  await ctx.capability.act('shelf.lend', { title: 'Dune' });

  const first = await runTestWebRound(ctx.view, 0);
  const second = await runTestWebRound(ctx.view, first.cursor);

  expect([first.invalidations, second.invalidations]).toStrictEqual([6, 0]);
});

test('it feeds a web session that reads activity without inspection its own reads, every round', async () => {
  const ctx = await setupTest();

  await ctx.capability.act('shelf.lend', { title: 'Dune' });

  const first = await runTestWebRound(ctx.capability, 0);
  const second = await runTestWebRound(ctx.capability, first.cursor);
  const third = await runTestWebRound(ctx.capability, second.cursor);

  expect([first.invalidations, second.invalidations, third.invalidations]).toStrictEqual([
    14, 8, 8,
  ]);
});

test('it keeps only the kind of an activity read, so the log holds no copy of a ruling reason', async () => {
  const ctx = await setupTest();

  await ctx.capability.act('shelf.lend', { title: 'Dune' });

  const activity = await ctx.capability.act('kernel.activity', {});

  invariant('actionID' in activity, 'the activity read is recorded');

  const payloads = await ctx.host.readActionPayloads(activity.actionID);

  expect(payloads.settled).toStrictEqual({ kind: 'present', payload: { kept: 'kind' } });
});

test('it lists the newest records first, from the newest, when asked', async () => {
  const ctx = await setupTest();

  await ctx.capability.act('shelf.lend', { title: 'Dune' });
  await ctx.capability.act('shelf.lend', { title: 'Emma' });
  await ctx.capability.act('shelf.lend', { title: 'Ulysses' });

  const page = await ctx.view.act('kernel.activity', { newestFirst: true, limit: 2 });

  const listed =
    page.kind === 'done' ? { count: page.value.records.length, hasMore: page.value.hasMore } : null;

  expect(listed).toStrictEqual({ count: 2, hasMore: true });
});

test('it pages back from nextBeforeSeq to the oldest record, newest first', async () => {
  const ctx = await setupTest();
  const first = await ctx.capability.act('shelf.lend', { title: 'Dune' });

  await ctx.capability.act('shelf.lend', { title: 'Emma' });
  await ctx.capability.act('shelf.lend', { title: 'Ulysses' });

  const newest = await ctx.view.act('kernel.activity', { newestFirst: true, limit: 2 });

  invariant(newest.kind === 'done' && newest.value.nextBeforeSeq !== null, 'the newest page reads');

  const older = await ctx.view.act('kernel.activity', {
    newestFirst: true,
    beforeSeq: newest.value.nextBeforeSeq,
    limit: 2,
  });

  const listed =
    older.kind === 'done'
      ? { ids: older.value.records.map((record) => record.id), hasMore: older.value.hasMore }
      : null;

  invariant('actionID' in first, 'the first lend is recorded');

  expect(listed).toStrictEqual({ ids: [first.actionID], hasMore: false });
});

test('it follows new records from the nextAfterSeq of a newest-first page', async () => {
  const ctx = await setupTest();

  await ctx.capability.act('shelf.lend', { title: 'Dune' });

  const opening = await ctx.view.act('kernel.activity', { newestFirst: true });

  invariant(opening.kind === 'done', 'the opening read');

  await ctx.capability.act('shelf.lend', { title: 'Emma' });

  const later = await ctx.view.act('kernel.activity', { afterSeq: opening.value.nextAfterSeq });

  const titles =
    later.kind === 'done' ? later.value.records.map((record) => record.operation) : null;

  expect(titles).toStrictEqual(['shelf.lend']);
});

test.each([
  ['beforeSeq without newestFirst', { beforeSeq: 4 }],
  ['afterSeq with newestFirst', { newestFirst: true, afterSeq: 4 }],
])('it refuses %s as invalid', async (_name, request) => {
  const ctx = await setupTest();
  const page = await ctx.view.actUnchecked('kernel.activity', request);

  expect(page.kind).toBe('invalid');
});

test('it names each source once, however often activity is read', async () => {
  const ctx = await setupTest();

  await ctx.capability.act('shelf.lend', { title: 'Dune' });

  const counts: number[] = [];

  for (let read = 0; read < 12; read += 1) {
    const activity = await ctx.capability.act('kernel.activity', {});

    const sources = activity.kind === 'done' ? (activity.sources ?? []) : [];

    counts.push(sources.length);
  }

  expect(counts.at(-1)).toBe(1);
});
