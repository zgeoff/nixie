import { expect, test } from 'bun:test';
import { EVENTS_OWNER } from '@heynixie/events';
import { seedDamagedPayload } from '@heynixie/events/test-utils';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { done } from '../../authoring/done.ts';
import { defineFeature } from '../../feature-kit/define-feature.ts';
import { startTestHost } from '../../test-utils/start-test-host.ts';
import type { ActivityRequest, PolicyInput, Ruling } from '../../types.ts';
import { runTestWebRound } from '../test-utils/run-test-web-round.ts';

interface ShelfTables {
  readonly shelf_books: { book_id: string };
}

async function setupTest() {
  const kit = defineFeature<ShelfTables>()({
    name: 'shelf',
    subjects: {
      book: { shortIDPrefix: 'bok', forget: 'plain' },
      reader: { shortIDPrefix: 'rdr', forget: 'plain' },
    },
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

    // A diary's lending stays between the lender and the shelf.
    isPrivate: (input) => input.title.startsWith('diary'),
    impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
    describe: (input) => ({ sentence: `Lend ${input.title}.`, fields: [] }),
    apply: async (tx, input) => {
      const book = tx.newSubject('shelf.book');

      await tx.append({
        kind: 'shelf.book-lent',
        subject: book,
        copies: [],
        payload: { title: input.title },
      });

      return done({ bookID: book.id });
    },
  });

  const giveBack = kit.operation({
    description: 'Marks a lent book as back on the shelf.',
    input: z.object({ bookID: z.string() }),
    output: z.object({}),
    impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Put a book back.', fields: [] }),
    apply: async (tx, input) => {
      await tx.append({
        kind: 'shelf.book-returned',
        subject: { type: 'shelf.book', id: input.bookID },
        copies: [],
        payload: {},
      });

      return done({});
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
    operations: { 'shelf.lend': lend, 'shelf.return': giveBack, 'shelf.count': count },
    projections: [
      kit.projection({
        name: 'books',
        version: 1,
        kinds: ['shelf.book-lent', 'shelf.book-returned'],
        reset: async (db) => {
          await db.deleteFrom('shelf_books').execute();
        },
        apply: async (db, event) => {
          await db
            .insertInto('shelf_books')
            .values({ book_id: event.subject.id })
            .onConflict((conflict) => conflict.doNothing())
            .execute();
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

  const host = await startTestHost({
    features: [shelf],
    policy,
    startMs: 2_000_000,
    actors: [
      { id: 'owner', label: 'you' },
      { id: 'helper', label: 'the helper' },
    ],
  });

  const view = host.capability(undefined, { inspection: true });

  return {
    host,
    capability: host.capability(),
    view,
    as: (actorID: string, cause: readonly { type: string; id: string }[] = []) =>
      host.host.capability({ id: actorID, label: actorID }, ['shelf.lend', 'kernel.activity'], {
        cause,
      }),

    // Reads the activity as inspection, with how many reads the store ran for the call.
    viewCounted: async (request: ActivityRequest = {}) => {
      const statements = host.store.recordStatements();

      const activity = await view.act('kernel.activity', request);

      const reads = statements.filter((statement) => statement.sql.startsWith('select'));

      invariant(activity.kind === 'done', 'the activity reads');

      return { records: activity.value.records, reads: reads.length };
    },
    damageRulings: async (actionID: string) => {
      const rows = await host.store.withReadTransaction((tx) =>
        EVENTS_OWNER.toTables(tx)
          .selectFrom('events_log')
          .select('event_id')
          .where('kind', '=', 'kernel.action-ruled')
          .where('subject_id', '=', actionID)
          .execute(),
      );

      for (const row of rows) {
        await seedDamagedPayload(host.store, row.event_id);
      }
    },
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
    summary: { sentence: 'Lend Dune.', fields: [] },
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

test('it lists 4 actions in as many reads as 1, each with its own rulings and sources', async () => {
  const ctx = await setupTest();

  const lend = async (title: string) => {
    const lent = await ctx.capability.act('shelf.lend', { title });

    invariant(lent.kind === 'done', `the policy allows lending, got ${lent.kind}`);

    return { actionID: lent.actionID, bookID: lent.value.bookID };
  };

  const first = await lend('Dune');
  const one = await ctx.viewCounted();
  const second = await lend('Emma');

  await ctx.capability.act('shelf.lend', { title: 'deny Ulysses' });

  const last = await lend('Walden');

  await ctx.damageRulings(second.actionID);

  const four = await ctx.viewCounted();

  const allowed = ['ruled on shelf.lend', 'ruled on shelf.lend'];
  const unreadable = 'The reason for this ruling is missing from the store or damaged.';

  expect(
    four.records.map((record) => ({
      reasons: record.rulings.map((entry) => entry.ruling.reason.text),
      sources: record.sources,
      result: record.result,
    })),
  ).toStrictEqual([
    { reasons: allowed, sources: [{ type: 'shelf.book', id: first.bookID }], result: 'done' },
    {
      reasons: [unreadable, unreadable],
      sources: [{ type: 'shelf.book', id: second.bookID }],
      result: 'done',
    },
    { reasons: ['ruled on shelf.lend'], sources: [], result: 'denied' },
    { reasons: allowed, sources: [{ type: 'shelf.book', id: last.bookID }], result: 'done' },
  ]);

  expect(four.reads).toBe(one.reads);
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
    isStoppedEarly: false,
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
  const page = await ctx.view.actByName('kernel.activity', request);

  expect(page.kind).toBe('invalid');
});

test('it keeps no summary of an action that was denied or only read something, and one of a private action for whoever asked', async () => {
  const ctx = await setupTest();

  await ctx.capability.act('shelf.lend', { title: 'deny Emma' });
  await ctx.capability.act('shelf.count', { title: 'Dune' });
  await ctx.capability.act('shelf.lend', { title: 'diary of Mina' });

  const activity = await ctx.capability.act('kernel.activity', {});

  const listed =
    activity.kind === 'done'
      ? activity.value.records.map((record) => [
          record.operation,
          record.result,
          record.summary?.sentence ?? null,
        ])
      : null;

  expect(listed).toStrictEqual([
    ['shelf.lend', 'denied', null],
    ['shelf.count', 'done', null],
    ['shelf.lend', 'done', 'Lend diary of Mina.'],
  ]);
});

test('it shows a private summary only to the actor who asked for the action', async () => {
  const ctx = await setupTest();

  await ctx.as('owner').act('shelf.lend', { title: 'diary of a year' });

  const read = async (actorID: string) => {
    const activity = await ctx.as(actorID).act('kernel.activity', { limit: 1 });

    return activity.kind === 'done' ? activity.value.records.map((record) => record.summary) : null;
  };

  const summaries = { owner: await read('owner'), helper: await read('helper') };

  expect(summaries).toStrictEqual({
    owner: [{ sentence: 'Lend diary of a year.', fields: [] }],
    helper: [null],
  });
});

test('it lists only the actions asked within fromMs and toMs', async () => {
  const ctx = await setupTest();

  await ctx.capability.act('shelf.lend', { title: 'Dune' });

  ctx.host.clock.advance(1000);

  await ctx.capability.act('shelf.lend', { title: 'Emma' });

  ctx.host.clock.advance(1000);

  await ctx.capability.act('shelf.lend', { title: 'Walden' });

  const page = await ctx.viewCounted({ fromMs: 2_001_000, toMs: 2_002_000 });

  expect(page.records.map((record) => record.summary?.sentence)).toStrictEqual(['Lend Emma.']);
});

test('it lists the actions about one thing, by their cause and by their sources, in as many reads as one', async () => {
  const ctx = await setupTest();

  const reader = { type: 'shelf.reader', id: 'r-1' };

  const lent = await ctx.as('owner', [reader]).act('shelf.lend', { title: 'Dune' });

  invariant(lent.kind === 'done', `the policy allows lending, got ${lent.kind}`);

  const book = { type: 'shelf.book', id: lent.value.bookID };

  const one = await ctx.viewCounted({ about: reader });

  await ctx.as('owner', [reader]).act('shelf.lend', { title: 'Emma' });
  await ctx.as('owner', [reader]).act('shelf.lend', { title: 'Walden' });
  await ctx.capability.act('shelf.lend', { title: 'Ulysses' });

  const byCause = await ctx.viewCounted({ about: reader });
  const bySource = await ctx.viewCounted({ about: book });

  expect({
    byCause: byCause.records.map((record) => record.summary?.sentence),
    bySource: bySource.records.map((record) => record.summary?.sentence),
    reads: byCause.reads,
  }).toStrictEqual({
    byCause: ['Lend Dune.', 'Lend Emma.', 'Lend Walden.'],
    bySource: ['Lend Dune.'],
    reads: one.reads,
  });
});

test('it names each source once, however often activity is read and however many actions drew on it', async () => {
  const ctx = await setupTest();
  const lent = await ctx.capability.act('shelf.lend', { title: 'Dune' });

  invariant(lent.kind === 'done', `the policy allows lending, got ${lent.kind}`);

  const returned = await ctx.capability.act('shelf.return', { bookID: lent.value.bookID });

  invariant(returned.kind === 'done', `the book comes back, got ${returned.kind}`);

  for (let read = 0; read < 11; read += 1) {
    await ctx.as('owner').act('kernel.activity', {});
  }

  const twelfth = await ctx.as('owner').act('kernel.activity', {});

  invariant(twelfth.kind === 'done', `the activity read ended ${twelfth.kind}`);

  expect(twelfth.sources).toHaveLength(1);
});

test('it names only what its own page shows, and none of what earlier reads of activity drew on', async () => {
  const ctx = await setupTest();

  const owner = ctx.as('owner');

  const lend = async (title: string) => {
    const lent = await owner.act('shelf.lend', { title });

    invariant(lent.kind === 'done', `the policy allows lending, got ${lent.kind}`);

    return { type: 'shelf.book', id: lent.value.bookID };
  };

  const read = async () => {
    const page = await owner.act('kernel.activity', { newestFirst: true, limit: 2 });

    invariant(page.kind === 'done', `the activity read ended ${page.kind}`);

    return page;
  };

  const first = await lend('Dune');

  await read();
  await lend('Emma');
  await read();

  const third = await lend('Walden');
  const last = await read();
  const aboutFirst = await ctx.view.act('kernel.activity', { about: first });

  expect({
    sources: last.sources,
    aboutFirst:
      aboutFirst.kind === 'done'
        ? aboutFirst.value.records.map((record) => record.operation)
        : null,
  }).toStrictEqual({
    sources: [third],
    aboutFirst: ['shelf.lend', 'kernel.activity'],
  });
});
