import { expect, test } from 'bun:test';
import { toTagged } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { waitForAbort } from '../../act/test-utils/wait-for-abort.ts';
import { done } from '../../authoring/done.ts';
import { refuse } from '../../authoring/refuse.ts';
import { StillWorkingError } from '../../authoring/still-working-error.ts';
import type { SubjectRef } from '../../core-tier/types.ts';
import { defineFeature } from '../../feature-kit/define-feature.ts';
import { readTestKernel } from '../../test-utils/read-test-kernel.ts';
import { startTestHost } from '../../test-utils/start-test-host.ts';
import { testKernelContexts } from '../../test-utils/test-kernel-contexts.ts';
import { waitForQuiet } from '../../test-utils/wait-for-quiet.ts';
import type { ActionID, ActivityRequest } from '../../types.ts';
import { readActivityPage } from './read-activity-page.ts';

// What the post office, the binder and the rules do, which a test may change.
interface ShelfOutside {
  attempt: (signal: AbortSignal) => Promise<null>;
  bind: () => Promise<void>;
  asksFirst: boolean;

  // The secrets nixie knows, which a test may add to.
  secrets: string[];
}

async function setupTest() {
  const outside: ShelfOutside = {
    attempt: () => Promise.resolve(null),
    bind: () => Promise.resolve(),
    asksFirst: false,
    secrets: ['hunter2'],
  };

  // Each call defines the feature again, as a new process does.
  const buildShelf = () => {
    const kit = defineFeature<object>()({
      name: 'shelf',
      subjects: {
        book: { shortIDPrefix: 'bok', forget: 'plain' },
        reader: { shortIDPrefix: 'rdr', forget: 'plain' },
      },
      migrations: [],
    });

    // The reader comes back in the result, the title only in the summary, and the note nowhere.
    const lend = kit.operation({
      description: 'Marks a book as lent to a reader.',
      input: z.object({ title: z.string(), reader: z.string(), note: z.string().optional() }),
      output: z.object({ bookID: z.string(), reader: z.string() }),
      impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
      describe: (input) => ({ sentence: `Lend ${input.title}.`, fields: [] }),
      apply: async (tx, input) => {
        const book = tx.newSubject('shelf.book');

        await tx.append({ kind: 'shelf.book-lent', subject: book, copies: [], payload: {} });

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

    const peek = kit.operation({
      description: 'Reads the ledger of a locked shelf.',
      input: z.object({ shelf: z.string() }),
      output: z.null(),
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
        uses: [],
        price: 0,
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

    const courier = kit.operation({
      description: 'Sends a book with a courier.',
      input: z.object({}),
      output: z.null(),
      impact: () => ({
        changesData: false,
        undoable: false,
        destinations: [{ kind: 'service', id: 'courier' }],
        widensAccess: false,
        uses: [],
        price: 0,
      }),
      describe: () => ({ sentence: 'Send a book.', fields: [] }),
      apply: (tx) => tx.send({}),
      send: {
        intent: z.object({}),
        retry: { kind: 'never' },
        attempt: (_intent, context) => outside.attempt(context.signal),
        probe: () => Promise.resolve({ kind: 'working', lookAtMs: 9_000_000 }),
        record: () => Promise.resolve(),
      },
    });

    const bind = kit.operation({
      description: 'Binds a book.',
      input: z.object({}),
      output: z.null(),
      impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
      describe: () => ({ sentence: 'Bind a book.', fields: [] }),
      prepare: () => outside.bind(),
      apply: () => Promise.resolve(done(null)),
    });

    return kit.feature({
      operations: {
        'shelf.bind': bind,
        'shelf.courier': courier,
        'shelf.lend': lend,
        'shelf.weigh': weigh,
        'shelf.peek': peek,
        'shelf.post': post,
        'shelf.inspect': inspect,
      },
      projections: [
        kit.projection({
          name: 'books',
          version: 1,
          kinds: ['shelf.book-lent'],
          reset: () => Promise.resolve(),
          apply: () => Promise.resolve(),
          forget: () => Promise.resolve(),
        }),
      ],
    });
  };

  const shelf = buildShelf();

  const host = await startTestHost({
    features: [shelf],
    policy: (_wired, input) =>
      Promise.resolve({
        kind:
          outside.asksFirst &&
          input.check.kind === 'new' &&
          (input.operation === 'shelf.lend' || input.operation === 'shelf.bind')
            ? 'ask'
            : 'allow',
        reason: { text: 'the shelf rules', credits: [] },
      }),
    startMs: 2_000_000,
    resultsKeptMs: 31_536_000_000,
    scrubText: (text) =>
      outside.secrets.reduce((shown, secret) => shown.replaceAll(secret, '[cut]'), text),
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
    outside,
    crash: () => host.crash([buildShelf()]),
    act: (operation: string, input: unknown = {}) => host.capability().actByName(operation, input),
    bind: () => host.capability().act('shelf.bind', {}, { once: 'bind-1' }),

    // Each action that has not ended, with what it reads as and where its sends stand.
    readOpen: async () => {
      const page = await view.act('kernel.activity', { state: 'open' });

      invariant(page.kind === 'done', `the activity read ended ${page.kind}`);

      return page.value.records.map((record) => ({
        operation: record.operation,
        result: record.result,
        sends: record.sends.map((send) => `${send.outcome} ${send.state ?? 'no state'}`),
      }));
    },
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
        tx.append({
          kind: 'shelf.book-lent',
          subject: tx.newSubject('shelf.book'),
          copies: [],
          payload: {},
        }),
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
          readingID: toTagged<ActionID>('none'),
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

test.each([
  ['the whole of a known secret', 'hunter2'],
  ['part of a known secret', 'hun'],
])('it matches no summary by %s, and still matches the words around it', async (_name, query) => {
  const ctx = await setupTest();

  await ctx.lend('the gate code hunter2', 'Sam');

  const found = {
    secret: await ctx.readSentences({ query }),
    around: await ctx.readSentences({ query: 'gate code' }),
  };

  expect({ secret: found.secret.records, around: found.around.records }).toStrictEqual({
    secret: [],
    around: ['Lend the gate code [cut].'],
  });
});

test.each([
  ['a summary', 'marigold', 'Sam'],
  ['a result', 'Dune', 'marigold'],
])('it cuts a secret learned after %s was stored', async (_name, title, reader) => {
  const ctx = await setupTest();

  await ctx.lend(title, reader);

  ctx.outside.secrets.push('marigold');

  const whole = await ctx.readSentences({ query: 'marigold' });
  const part = await ctx.readSentences({ query: 'mari' });

  expect({ whole: whole.records, part: part.records }).toStrictEqual({ whole: [], part: [] });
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

test("it matches an action's result and its summary for every actor, whoever asked for the action", async () => {
  const ctx = await setupTest();

  await ctx.as('owner').act('shelf.lend', { title: 'Dracula', reader: 'Okafor' });

  const found = {
    owner: [
      await ctx.readOperationsAs('owner', 'okafor'),
      await ctx.readOperationsAs('owner', 'dracula'),
    ],
    helper: [
      await ctx.readOperationsAs('helper', 'okafor'),
      await ctx.readOperationsAs('helper', 'dracula'),
    ],
  };

  expect(found).toStrictEqual({
    owner: [['shelf.lend'], ['shelf.lend']],
    helper: [['shelf.lend'], ['shelf.lend']],
  });
});

test('it matches why an action failed for every actor, whoever asked for the action', async () => {
  const ctx = await setupTest();

  await ctx.as('owner').act('shelf.peek', { shelf: 'locked' });

  const found = {
    owner: await ctx.readOperationsAs('owner', 'okafor'),
    helper: await ctx.readOperationsAs('helper', 'okafor'),
  };

  expect(found).toStrictEqual({ owner: ['shelf.peek'], helper: ['shelf.peek'] });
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

test('it lists an action that waits on a card as open, until its answer', async () => {
  const ctx = await setupTest();

  ctx.outside.asksFirst = true;

  await ctx.act('shelf.lend', { title: 'Dune', reader: 'Sam' });

  const open = await ctx.readOpen();

  expect(open).toStrictEqual([{ operation: 'shelf.lend', result: 'asked', sends: [] }]);
});

test('it lists an action as open while it prepares, and one that a crash cut no more', async () => {
  const ctx = await setupTest();

  const binding = Promise.withResolvers<void>();

  ctx.outside.bind = () => {
    binding.resolve();

    return new Promise(() => {});
  };

  void ctx.bind();

  await binding.promise;

  const open = await ctx.readOpen();
  const restarted = await ctx.crash();
  const after = await restarted.capability().act('kernel.activity', { state: 'open' });

  expect({
    open,
    after: after.kind === 'done' ? after.value.records : after.kind,
  }).toStrictEqual({
    open: [{ operation: 'shelf.bind', result: 'preparing', sends: [] }],
    after: [],
  });
});

test('it lists a queued, a running and a still working send as open', async () => {
  const ctx = await setupTest();

  ctx.outside.attempt = () => Promise.reject(new StillWorkingError({ lookAtMs: 8_000_000 }));

  await ctx.act('shelf.courier');

  await waitForQuiet();

  ctx.outside.attempt = waitForAbort;

  await ctx.act('shelf.courier');

  await waitForQuiet();

  await ctx.act('kernel.pause');
  await ctx.act('shelf.courier');

  await waitForQuiet();

  const open = await ctx.readOpen();

  expect(open).toStrictEqual([
    { operation: 'shelf.courier', result: 'sending', sends: ['pending working'] },
    { operation: 'shelf.courier', result: 'sending', sends: ['pending attempting'] },
    { operation: 'shelf.courier', result: 'sending', sends: ['pending queued'] },
  ]);
});

test('it lists the open sends of the work that about names, and no other', async () => {
  const ctx = await setupTest();

  const reader = { type: 'shelf.reader', id: 'r-1' };

  await ctx.act('kernel.pause');
  await ctx.host.capability(undefined, { cause: [reader] }).act('shelf.courier', {});
  await ctx.act('shelf.courier');

  const operations = await ctx.readOperations({ about: reader, state: 'open' });

  expect(operations).toStrictEqual(['shelf.courier']);
});

test('it lists no action that has ended as open', async () => {
  const ctx = await setupTest();

  await ctx.lend('Dune', 'Sam Okafor');
  await ctx.postBook('ada@example.test');

  const open = await ctx.readOpen();

  expect(open).toStrictEqual([]);
});

test('it reads one action by its ID, a routine read included, and nothing for an unknown ID', async () => {
  const ctx = await setupTest();
  const lent = await ctx.lend('Dune', 'Sam Okafor');
  const event = await ctx.shelveBook();
  const inspected = await ctx.inspect(event.eventID);

  invariant(inspected.kind === 'done', 'the shelf keeps the record');

  const found = await ctx.readOperations({ actionID: lent.actionID });
  const routine = await ctx.readOperations({ actionID: inspected.actionID });
  const unknown = await ctx.readOperations({ actionID: toTagged<ActionID>('gone') });

  expect({ found, routine, unknown }).toStrictEqual({
    found: ['shelf.lend'],
    routine: ['shelf.inspect'],
    unknown: [],
  });
});

test('it reads an action by its ID with no summary once its words are forgotten', async () => {
  const ctx = await setupTest();
  const lent = await ctx.lend('Dune', 'Sam Okafor');

  await ctx.forget({ type: 'kernel.action', id: lent.actionID });

  const page = await ctx.readSentences({ actionID: lent.actionID });

  expect(page.records).toStrictEqual([null]);
});

test('it refuses another filter beside the ID of an action', async () => {
  const ctx = await setupTest();
  const lent = await ctx.lend('Dune', 'Sam Okafor');
  const read = await ctx.view.act('kernel.activity', { actionID: lent.actionID, limit: 5 });

  expect(read).toStrictEqual({ kind: 'invalid', issues: [expect.any(Object)] });
});

test('it lists an approved action as preparing once its card has closed', async () => {
  const ctx = await setupTest();

  const binding = Promise.withResolvers<void>();

  ctx.outside.asksFirst = true;

  ctx.outside.bind = () => {
    binding.resolve();

    return new Promise(() => {});
  };

  await ctx.bind();

  const listed = await ctx.host.capability().act('kernel.questions', { state: 'open' });

  invariant(listed.kind === 'done', 'the questions read');

  const [question] = listed.value;

  invariant(question?.description.kind === 'drawn', 'one card waits');

  void ctx.host.capability().act('kernel.answer', {
    questionID: question.id,
    choice: 'approve',
    seenDescriptionVersion: question.description.version,
  });

  await binding.promise;

  const open = await ctx.readOpen();

  expect(open).toStrictEqual([
    { operation: 'shelf.bind', result: 'preparing', sends: [] },
    { operation: 'kernel.answer', result: 'preparing', sends: [] },
  ]);

  await ctx.crash();
});
