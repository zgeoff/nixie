import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { done } from '../../authoring/done.ts';
import { refuse } from '../../authoring/refuse.ts';
import type { SubjectRef } from '../../core-tier/types.ts';
import { defineFeature } from '../../feature-kit/define-feature.ts';
import { seedUnmarkedAbandonedSend } from '../../sends/test-utils/seed-unmarked-abandoned-send.ts';
import { readTestKernel } from '../../test-utils/read-test-kernel.ts';
import { startTestHost } from '../../test-utils/start-test-host.ts';
import { testKernelContexts } from '../../test-utils/test-kernel-contexts.ts';
import type { ActivityRequest } from '../../types.ts';
import { readActivityPage } from './read-activity-page.ts';

async function setupTest() {
  const kit = defineFeature<object>()({
    name: 'shelf',
    subjects: { book: { shortIDPrefix: 'bok' }, reader: { shortIDPrefix: 'rdr' } },
    migrations: [],
  });

  // The reader comes back in the result, the title only in the summary, and the note nowhere.
  const lend = kit.operation({
    description: 'Marks a book as lent to a reader.',
    input: z.object({ title: z.string(), reader: z.string(), note: z.string().optional() }),
    output: z.object({ bookID: z.string(), reader: z.string() }),
    isPrivate: (input) => input.title.startsWith('diary'),
    impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
    describe: (input) => ({ sentence: `Lend ${input.title}.`, fields: [] }),
    apply: async (tx, input) => {
      const book = tx.newSubject('shelf.book');

      await tx.append({ kind: 'shelf.book-lent', subject: book, payload: {} });

      return done({ bookID: book.id, reader: input.reader });
    },
  });

  const weigh = kit.operation({
    description: 'Weighs the books on the shelf.',
    input: z.object({ shelf: z.string() }),
    output: z.null(),
    refusal: z.object({ code: z.string() }),
    describeRefusal: () => 'The scale is out of reach.',

    // A read keeps no summary, so the shelf's weighing counts as a change.
    impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Weigh a shelf.', fields: [] }),
    apply: (_tx, input) => {
      invariant(input.shelf !== 'fallen', 'the shelf toppled sideways');

      return Promise.resolve(refuse({ code: 'scale-missing' }));
    },
  });

  // A read keeps no summary, so nothing but the operation marks its failure as private.
  const peek = kit.operation({
    description: 'Reads the ledger of a locked shelf.',
    input: z.object({ shelf: z.string() }),
    output: z.null(),
    isPrivate: () => true,
    impact: () => ({ changesData: false, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Peek at a ledger.', fields: [] }),
    apply: () => {
      invariant(false, 'the ledger names Okafor');
    },
  });

  // The post office's receipt comes back only in the send's outcome.
  const post = kit.operation({
    description: 'Posts a book to a reader.',
    input: z.object({ to: z.string() }),
    output: z.null(),
    impact: (input) => ({
      changesData: false,
      undoable: false,
      destinations: [{ kind: 'email', id: input.to }],
      widensAccess: false,
    }),
    describe: () => ({ sentence: 'Post a book.', fields: [] }),
    apply: (tx, input) => tx.send({ to: input.to }),
    send: {
      intent: z.object({ to: z.string() }),
      retry: { kind: 'never' },
      attempt: (intent) =>
        intent.to === 'lost@example.test'
          ? Promise.reject(new Error('the post office never answered'))
          : Promise.resolve({ receipt: 'stamped at the Leith office' }),
      record: () => Promise.resolve(),
    },
  });

  // It reads the book's record and names no source, so it only read the book.
  const inspect = kit.operation({
    description: 'Reads the record of a lent book.',
    input: z.object({ bookEventID: z.string() }),
    output: z.null(),
    impact: () => ({ changesData: false, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Inspect a book.', fields: [] }),
    sources: () => [],
    apply: async (tx, input) => {
      await tx.readPayload(input.bookEventID);

      return done(null);
    },
  });

  const shelf = kit.feature({
    operations: {
      'shelf.lend': lend,
      'shelf.weigh': weigh,
      'shelf.peek': peek,
      'shelf.post': post,
      'shelf.inspect': inspect,
    },
    projections: [
      kit.projection({
        name: 'books',
        version: '1',
        kinds: ['shelf.book-lent'],
        reset: () => Promise.resolve(),
        apply: () => Promise.resolve(),
        forget: () => Promise.resolve(),
      }),
    ],
  });

  const host = await startTestHost({
    features: [shelf],
    startMs: 2_000_000,
    resultsKeptMs: 31_536_000_000,
    scrubText: (text) => text.replaceAll('hunter2', '[cut]'),
    actors: [
      { id: 'owner', label: 'you' },
      { id: 'helper', label: 'the helper' },
    ],
  });

  const kernelContext = testKernelContexts.get(host);

  invariant(kernelContext !== undefined, 'a test host holds its kernel context');

  const view = host.capability(undefined, { inspection: true });

  const as = (actorID: string, cause: readonly SubjectRef[] = []) =>
    host.host.capability(
      { id: actorID, label: actorID },
      ['shelf.lend', 'shelf.peek', 'kernel.activity'],
      { cause },
    );

  return {
    host,
    kernelContext,
    view,
    as,
    lend: async (title: string, reader: string, note?: string) => {
      const input = note === undefined ? { title, reader } : { title, reader, note };

      const lent = await host.capability().act('shelf.lend', input);

      invariant(lent.kind === 'done', `the lend ended ${lent.kind}`);

      return lent;
    },
    weigh: (shelfName: string) => host.capability().act('shelf.weigh', { shelf: shelfName }),
    shelveBook: () =>
      host.write(shelf, (tx) =>
        tx.append({ kind: 'shelf.book-lent', subject: tx.newSubject('shelf.book'), payload: {} }),
      ),
    inspect: (bookEventID: string) => host.capability().act('shelf.inspect', { bookEventID }),

    // The operation of each record on one page the inspection view reads.
    readOperations: async (request: ActivityRequest) => {
      const page = await view.act('kernel.activity', request);

      invariant(page.kind === 'done', `the activity read ended ${page.kind}`);

      return page.value.records.map((record) => record.operation);
    },
    forget: (subject: SubjectRef) => host.capability().act('kernel.forget', { subject }),

    // The summaries of one page the inspection view reads, with its paging fields.
    readSentences: async (request: ActivityRequest) => {
      const page = await view.act('kernel.activity', request);

      invariant(page.kind === 'done', `the activity read ended ${page.kind}`);

      const records = page.value.records.map((record) => record.summary?.sentence ?? null);

      return { ...page.value, records };
    },
    postBook: (to: string) =>
      host.capability().act('shelf.post', { to }, { waitForOutcomeMs: 5000 }),

    // The sends of each record on one page the inspection view reads.
    readSends: async () => {
      const page = await view.act('kernel.activity', {});

      invariant(page.kind === 'done', `the activity read ended ${page.kind}`);

      return page.value.records.flatMap((record) => record.sends);
    },
    readOperationsAs: async (actorID: string, query: string) => {
      const page = await as(actorID).act('kernel.activity', { query });

      invariant(page.kind === 'done', `the activity read ended ${page.kind}`);

      return page.value.records.map((record) => record.operation);
    },
    readOwnerPage: (request: ActivityRequest, scanMost: number, scanBatch: number) =>
      readTestKernel(host, async (context, ktx) => {
        const page = await readActivityPage(context, ktx, {
          request,
          readerID: 'owner',
          scanMost,
          scanBatch,
        });

        const records = page.records.map((record) => record.summary?.sentence ?? null);

        return { ...page, records };
      }),
  };
}

test('it lists only the actions whose result holds every word of a query, in any case', async () => {
  const ctx = await setupTest();

  await ctx.lend('Dune', 'Sam Okafor');
  await ctx.lend('Emma', 'Sam Lee');
  await ctx.lend('Walden', 'Ada Okafor');

  const page = await ctx.readSentences({ query: 'sam OKAFOR' });

  expect(page.records).toStrictEqual(['Lend Dune.']);
});

test.each([
  ['part of a word', 'kaf', ['Lend Dune.']],
  ['function words, so a phrase with another one finds nothing', 'met before dawn', []],
  ['function words, so the phrase finds its action', 'met after dawn', ['Lend Dune.']],
])('it matches %s', async (_name, query, expected) => {
  const ctx = await setupTest();

  await ctx.lend('Dune', 'Okafor, met after dawn');

  const page = await ctx.readSentences({ query });

  expect(page.records).toStrictEqual(expected);
});

test.each([
  ['the reason a failed action gives', 'fallen', 'toppled sideways'],
  ['the sentence of a refusal', 'north', 'out of reach'],
  ['the value of a refusal', 'north', 'scale-missing'],
])('it finds a word in %s', async (_name, shelfName, query) => {
  const ctx = await setupTest();

  await ctx.weigh(shelfName);

  const page = await ctx.readSentences({ query });

  expect(page.records).toStrictEqual(['Weigh a shelf.']);
});

test("it finds a word in a send's outcome", async () => {
  const ctx = await setupTest();

  await ctx.host.capability().act(
    'shelf.post',
    { to: 'sam@example.test' },
    {
      waitForOutcomeMs: 5000,
    },
  );

  const page = await ctx.readSentences({ query: 'leith' });

  expect(page.records).toStrictEqual(['Post a book.']);
});

test("it finds a word in the summary's sentence", async () => {
  const ctx = await setupTest();

  await ctx.lend('Dune', 'Sam');
  await ctx.lend('Emma', 'Ada');

  const page = await ctx.readSentences({ query: 'dune' });

  expect(page.records).toStrictEqual(['Lend Dune.']);
});

test.each([
  ['a word only the input holds', 'paperback'],
  ['a key of the result', 'bookid'],
  ['the kind of the result', 'done'],
  ['a secret the scrub cut from the result', 'hunter2'],
])('it never matches %s', async (_name, query) => {
  const ctx = await setupTest();

  await ctx.lend('Dune', 'hunter2', 'paperback');

  const page = await ctx.readSentences({ query });

  expect(page.records).toStrictEqual([]);
});

test('it never finds a word of a result that expired, and still finds its summary', async () => {
  const ctx = await setupTest();

  await ctx.lend('Dune', 'Okafor');

  ctx.host.clock.advance(31_536_000_000);

  await ctx.host.runWorker('kernel.result-expiry');

  const found = {
    result: await ctx.readSentences({ query: 'okafor' }),
    summary: await ctx.readSentences({ query: 'dune' }),
  };

  expect({ result: found.result.records, summary: found.summary.records }).toStrictEqual({
    result: [],
    summary: ['Lend Dune.'],
  });
});

test('it never finds a word of a result a forget erased', async () => {
  const ctx = await setupTest();
  const lent = await ctx.lend('Dune', 'Okafor');

  await ctx.forget({ type: 'shelf.book', id: lent.value.bookID });

  const page = await ctx.readSentences({ query: 'okafor' });

  expect(page.records).toStrictEqual([]);
});

test("it matches a private action's words only for the actor who asked for it", async () => {
  const ctx = await setupTest();

  await ctx.as('owner').act('shelf.lend', { title: 'diary of a year', reader: 'Okafor' });

  const found = {
    owner: [
      await ctx.readOperationsAs('owner', 'okafor'),
      await ctx.readOperationsAs('owner', 'diary'),
    ],
    helper: [
      await ctx.readOperationsAs('helper', 'okafor'),
      await ctx.readOperationsAs('helper', 'diary'),
    ],
  };

  expect(found).toStrictEqual({
    owner: [['shelf.lend'], ['shelf.lend']],
    helper: [[], []],
  });
});

test('it matches the failure of an operation that may keep its result private only for the actor who asked', async () => {
  const ctx = await setupTest();

  await ctx.as('owner').act('shelf.peek', { shelf: 'locked' });

  const found = {
    owner: await ctx.readOperationsAs('owner', 'okafor'),
    helper: await ctx.readOperationsAs('helper', 'okafor'),
  };

  expect(found).toStrictEqual({ owner: ['shelf.peek'], helper: [] });
});

test('it keeps fromMs, toMs and about beside a query', async () => {
  const ctx = await setupTest();

  const reader = { type: 'shelf.reader', id: 'r-1' };

  await ctx.as('owner', [reader]).act('shelf.lend', { title: 'Dune', reader: 'Okafor' });

  ctx.host.clock.advance(1000);

  await ctx.as('owner', [reader]).act('shelf.lend', { title: 'Emma', reader: 'Okafor' });
  await ctx.lend('Walden', 'Okafor');

  ctx.host.clock.advance(1000);

  await ctx.as('owner', [reader]).act('shelf.lend', { title: 'Ulysses', reader: 'Okafor' });

  const page = await ctx.readSentences({
    query: 'okafor',
    fromMs: 2_001_000,
    toMs: 2_002_000,
    about: reader,
  });

  expect(page.records).toStrictEqual(['Lend Emma.']);
});

test('it lists an action that only read a record under about naming that record', async () => {
  const ctx = await setupTest();
  const book = await ctx.shelveBook();

  await ctx.inspect(book.eventID);

  const operations = await ctx.readOperations({ about: book.subject });

  expect(operations).toStrictEqual(['shelf.inspect']);
});

test('it pages a query oldest first with no repeat and no gap', async () => {
  const ctx = await setupTest();

  await ctx.lend('Dune', 'Okafor');
  await ctx.lend('Emma', 'Lee');
  await ctx.lend('Walden', 'Okafor');
  await ctx.lend('Persuasion', 'Lee');
  await ctx.lend('Ulysses', 'Okafor');

  const first = await ctx.readSentences({ query: 'okafor', limit: 2 });

  const second = await ctx.readSentences({
    query: 'okafor',
    limit: 2,
    afterSeq: first.nextAfterSeq,
  });

  expect({
    records: [...first.records, ...second.records],
    hasMore: [first.hasMore, second.hasMore],
  }).toStrictEqual({
    records: ['Lend Dune.', 'Lend Walden.', 'Lend Ulysses.'],
    hasMore: [true, false],
  });
});

test('it pages a query newest first with no repeat and no gap', async () => {
  const ctx = await setupTest();

  await ctx.lend('Dune', 'Okafor');
  await ctx.lend('Emma', 'Lee');
  await ctx.lend('Walden', 'Okafor');
  await ctx.lend('Persuasion', 'Lee');
  await ctx.lend('Ulysses', 'Okafor');

  const first = await ctx.readSentences({ query: 'okafor', newestFirst: true, limit: 2 });

  invariant(first.nextBeforeSeq !== null, 'the first page holds a match');

  const second = await ctx.readSentences({
    query: 'okafor',
    newestFirst: true,
    limit: 2,
    beforeSeq: first.nextBeforeSeq,
  });

  expect({
    records: [...first.records, ...second.records],
    hasMore: [first.hasMore, second.hasMore],
  }).toStrictEqual({
    records: ['Lend Ulysses.', 'Lend Walden.', 'Lend Dune.'],
    hasMore: [true, false],
  });
});

test('it finds the one match behind actions that hold none, in one call', async () => {
  const ctx = await setupTest();

  await ctx.lend('Dune', 'Lee');
  await ctx.lend('Emma', 'Lee');
  await ctx.lend('Walden', 'Lee');
  await ctx.lend('Ulysses', 'Okafor');

  const page = await ctx.readSentences({ query: 'okafor', limit: 1 });

  expect(page).toStrictEqual({
    records: ['Lend Ulysses.'],
    nextAfterSeq: expect.any(Number),
    nextBeforeSeq: expect.any(Number),
    hasMore: false,
    isStoppedEarly: false,
  });
});

test('it stops a query once the page holds limit matches, and says more actions wait', async () => {
  const ctx = await setupTest();

  await ctx.lend('Dune', 'Okafor');
  await ctx.lend('Emma', 'Lee');

  const page = await ctx.readSentences({ query: 'okafor', limit: 1 });

  expect(page).toStrictEqual({
    records: ['Lend Dune.'],
    nextAfterSeq: expect.any(Number),
    nextBeforeSeq: expect.any(Number),
    hasMore: true,
    isStoppedEarly: false,
  });
});

test.each<[string, ActivityRequest]>([
  ['oldest first', { query: 'okafor' }],
  ['newest first', { query: 'okafor', newestFirst: true }],
])(
  '#readActivityPage reads %s to the last action at exactly its most, and says nothing more waits',
  async (_name, request) => {
    const ctx = await setupTest();

    await ctx.lend('Dune', 'Lee');
    await ctx.lend('Emma', 'Lee');
    await ctx.lend('Walden', 'Lee');

    const page = await ctx.readOwnerPage(request, 3, 500);

    expect(page).toStrictEqual({
      records: [],
      nextAfterSeq: 0,
      nextBeforeSeq: null,
      hasMore: false,
      isStoppedEarly: false,
    });
  },
);

test('it lists every match a query finds short of its most, and says it did not stop early', async () => {
  const ctx = await setupTest();

  await ctx.lend('Dune', 'Okafor');
  await ctx.lend('Emma', 'Lee');
  await ctx.lend('Walden', 'Okafor');
  await ctx.lend('Ulysses', 'Okafor');

  const page = await ctx.readSentences({ query: 'okafor' });

  expect({ records: page.records, isStoppedEarly: page.isStoppedEarly }).toStrictEqual({
    records: ['Lend Dune.', 'Lend Walden.', 'Lend Ulysses.'],
    isStoppedEarly: false,
  });
});

test('#readActivityPage stops a query at its most, with the cursor at the last action read', async () => {
  const ctx = await setupTest();

  await ctx.lend('Dune', 'Lee');
  await ctx.lend('Emma', 'Lee');
  await ctx.lend('Walden', 'Lee');
  await ctx.lend('Persuasion', 'Lee');
  await ctx.lend('Ulysses', 'Okafor');

  const firstThree = await ctx.readOwnerPage({ limit: 3 }, 3, 500);
  const page = await ctx.readOwnerPage({ query: 'okafor' }, 3, 500);

  expect(page).toStrictEqual({
    records: [],
    nextAfterSeq: firstThree.nextAfterSeq,
    nextBeforeSeq: null,
    hasMore: true,
    isStoppedEarly: true,
  });
});

test('#readActivityPage goes on from the cursor of a query that stopped at its most', async () => {
  const ctx = await setupTest();

  await ctx.lend('Dune', 'Lee');
  await ctx.lend('Emma', 'Lee');
  await ctx.lend('Walden', 'Lee');
  await ctx.lend('Persuasion', 'Lee');
  await ctx.lend('Ulysses', 'Okafor');

  const stopped = await ctx.readOwnerPage({ query: 'okafor' }, 3, 500);
  const page = await ctx.readOwnerPage({ query: 'okafor', afterSeq: stopped.nextAfterSeq }, 3, 500);

  expect({ records: page.records, isStoppedEarly: page.isStoppedEarly }).toStrictEqual({
    records: ['Lend Ulysses.'],
    isStoppedEarly: false,
  });
});

test('#readActivityPage stops a newest-first query at its most, with the cursor at the last action read', async () => {
  const ctx = await setupTest();

  await ctx.lend('Dune', 'Okafor');
  await ctx.lend('Emma', 'Lee');
  await ctx.lend('Walden', 'Lee');
  await ctx.lend('Persuasion', 'Lee');
  await ctx.lend('Ulysses', 'Lee');

  const lastThree = await ctx.readOwnerPage({ newestFirst: true, limit: 3 }, 3, 500);
  const page = await ctx.readOwnerPage({ query: 'okafor', newestFirst: true }, 3, 500);

  expect(page).toStrictEqual({
    records: [],
    nextAfterSeq: 0,
    nextBeforeSeq: lastThree.nextBeforeSeq,
    hasMore: true,
    isStoppedEarly: true,
  });
});

test('#readActivityPage goes on newest first from the cursor of a query that stopped at its most', async () => {
  const ctx = await setupTest();

  await ctx.lend('Dune', 'Okafor');
  await ctx.lend('Emma', 'Lee');
  await ctx.lend('Walden', 'Lee');
  await ctx.lend('Persuasion', 'Lee');
  await ctx.lend('Ulysses', 'Lee');

  const stopped = await ctx.readOwnerPage({ query: 'okafor', newestFirst: true }, 3, 500);

  invariant(stopped.nextBeforeSeq !== null, 'the stopped query points at the last action read');

  const page = await ctx.readOwnerPage(
    { query: 'okafor', newestFirst: true, beforeSeq: stopped.nextBeforeSeq },
    3,
    500,
  );

  expect({ records: page.records, isStoppedEarly: page.isStoppedEarly }).toStrictEqual({
    records: ['Lend Dune.'],
    isStoppedEarly: false,
  });
});

test('#readActivityPage finds the first action of each batch, with no repeat and no gap', async () => {
  const ctx = await setupTest();

  await ctx.lend('Dune', 'Okafor');
  await ctx.lend('Emma', 'Lee');
  await ctx.lend('Walden', 'Okafor');
  await ctx.lend('Persuasion', 'Lee');
  await ctx.lend('Ulysses', 'Okafor');

  const page = await ctx.readOwnerPage({ query: 'okafor' }, 5000, 2);

  expect({
    records: page.records,
    hasMore: page.hasMore,
    isStoppedEarly: page.isStoppedEarly,
  }).toStrictEqual({
    records: ['Lend Dune.', 'Lend Walden.', 'Lend Ulysses.'],
    hasMore: false,
    isStoppedEarly: false,
  });
});

test.each([
  ['an empty query', ''],
  ['a query of whitespace alone', ' \t '],
  ['a query over 200 characters', 'a'.repeat(201)],
])('it refuses %s as invalid', async (_name, query) => {
  const ctx = await setupTest();
  const page = await ctx.view.actByName('kernel.activity', { query });

  expect(page.kind).toBe('invalid');
});

test('it says that a send you dropped after a lost attempt may have gone', async () => {
  const ctx = await setupTest();

  await ctx.postBook('lost@example.test');

  const listed = await ctx.host.capability().act('kernel.questions', { state: 'open' });

  invariant(listed.kind === 'done', `the question list ended ${listed.kind}`);

  const [question] = listed.value;

  invariant(question !== undefined, 'a question is open');

  await ctx.host.capability().act('kernel.answer', {
    questionID: question.id,
    choice: 'drop',
    seenDescriptionVersion: null,
  });

  const sends: unknown = await ctx.readSends();

  expect(sends).toStrictEqual([
    { sendID: expect.any(String), outcome: 'abandoned', mayHaveGone: true, sources: [] },
  ]);
});

test('it reads an abandoned send whose older outcome event says nothing of a lost attempt as before', async () => {
  const ctx = await setupTest();

  await ctx.postBook('lost@example.test');

  const [lost] = await ctx.readSends();

  invariant(lost !== undefined, 'the send is listed');

  await seedUnmarkedAbandonedSend(ctx.kernelContext, lost.sendID);

  const sends: unknown = await ctx.readSends();

  expect(sends).toStrictEqual([{ sendID: lost.sendID, outcome: 'abandoned', sources: [] }]);
});
