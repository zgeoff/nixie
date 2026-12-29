import { expect, onTestFinished, test } from 'bun:test';
import { EVENTS_OWNER, openEventLog, openLocalKeyRing } from '@heynixie/events';
import { seedDamagedDerived } from '@heynixie/events/test-utils';
import type { WriteTransaction } from '@heynixie/storage';
import { createTestStore } from '@heynixie/storage/test-utils';
import { waitFor } from '@zgeoff/testing';
import { createSearch } from './create-search.ts';
import {
  buildFakeEncoderSession,
  buildFakeKeywordIndex,
  buildWorkContext,
} from './test-utils/index.ts';
import type { Encoder, QueryVector, SearchFailure, SearchRequest } from './types.ts';

async function setupTest() {
  const hookErrors: unknown[] = [];

  const store = await createTestStore([EVENTS_OWNER], {
    onCommitHookError: (error) => {
      hookErrors.push(error);
    },
  });

  onTestFinished(() => {
    expect(hookErrors).toStrictEqual([]);
  });

  const keyRing = openLocalKeyRing(crypto.getRandomValues(new Uint8Array(32)));
  const reported: SearchFailure[] = [];
  const faults = { isRemoveBroken: false };

  const session = buildFakeEncoderSession({
    meanings: { train: 1, rail: 1, railway: 1, boiler: 2, heating: 2, radiator: 2 },
    failingWord: 'unreadable',
  });

  const opens = { count: 0 };

  const encoder: Encoder = {
    id: 'fake-encoder-1',
    open: () => {
      opens.count += 1;

      return Promise.resolve(session);
    },
  };

  const openHost = async (wired: Encoder | null) => {
    const search = createSearch({
      owners: [
        {
          owner: 'garden',
          declarations: [
            {
              kind: 'garden.planted',
              keywords: (payload) => (typeof payload['text'] === 'string' ? payload['text'] : null),
              vectors: (payload) => (typeof payload['text'] === 'string' ? payload['text'] : null),
            },
            {
              kind: 'garden.tagged',
              keywords: (payload) => {
                if (!Array.isArray(payload['tags'])) {
                  throw new TypeError('the tags are missing');
                }

                return payload['tags'].join(' ');
              },
            },
            {
              kind: 'garden.labelled',
              keywords: (payload) => (typeof payload['text'] === 'string' ? payload['text'] : null),
              vectors: (payload) =>
                Array.isArray(payload['phrases'])
                  ? payload['phrases'].filter((phrase) => typeof phrase === 'string')
                  : null,
            },
          ],
        },
        {
          owner: 'shed',
          declarations: [
            {
              kind: 'shed.stored',
              keywords: (payload) => (typeof payload['text'] === 'string' ? payload['text'] : null),
            },
          ],
        },
      ],
      openKeywordIndex: () => {
        const index = buildFakeKeywordIndex();

        return {
          ...index,
          remove: (key) => {
            if (faults.isRemoveBroken) {
              throw new Error('the index is locked');
            }

            index.remove(key);
          },
        };
      },
      encoder: wired,
      excludedWords: ['Robin'],
      report: (failure) => {
        reported.push(failure);
      },
    });

    onTestFinished(() => search.close());

    const garden = search.for('garden');

    const log = openEventLog({
      keyRing,
      ids: { uuid: () => crypto.randomUUID() },
      projections: [],
      inMemory: [garden.feed, search.for('shed').feed],
    });

    await store.withWriteTransaction((tx) => log.bindKeyRing(tx));
    await store.withWriteTransaction((tx) => log.replayInMemory(tx));

    const built = buildWorkContext(store, log.derived);
    const transactions = { reads: 0, writes: 0 };

    const context: typeof built = {
      read: (work) => {
        transactions.reads += 1;

        return built.read(work);
      },
      write: (work) => {
        transactions.writes += 1;

        return built.write(work);
      },
    };

    // A nixie that isn't stopping.
    const idle = new AbortController().signal;

    return {
      search,
      log,
      garden,
      transactions,
      runWorkUntil: (atMs: number, closing: AbortSignal, signal = closing) =>
        garden.encodeWorker.work({ ...context, atMs, closing, signal }),
      runWorkAbortingAfterRead: (atMs: number) => {
        const controller = new AbortController();

        return garden.encodeWorker.work({
          ...context,
          read: async (work) => {
            const result = await context.read(work);

            controller.abort();

            return result;
          },
          atMs,
          closing: controller.signal,
          signal: controller.signal,
        });
      },
      runWork: (atMs: number) =>
        garden.encodeWorker.work({ ...context, atMs, closing: idle, signal: idle }),
      runWorkFailingRead: (atMs: number) =>
        garden.encodeWorker.work({
          ...context,
          read: () => Promise.reject(new Error('the disk is unreadable')),
          atMs,
          closing: idle,
          signal: idle,
        }),
      runWorkFailingWrite: (atMs: number) =>
        garden.encodeWorker.work({
          ...context,
          write: (work) =>
            context.write(async (tx) => {
              await work(tx);

              throw new Error('the disk is full');
            }),
          atMs,
          closing: idle,
          signal: idle,
        }),
    };
  };

  return {
    faults,
    takeHookErrors: () => hookErrors.splice(0),
    store,
    session,
    encoder,
    opens,
    reported,
    openHost,
    buildEvent: (kind: string, eventID: string, subjectID: string, text: string) => ({
      eventID,
      atMs: 1,
      actorID: 'actor-a',
      kind,
      subject: { type: `${kind.split('.')[0] ?? ''}.bed`, id: subjectID },
      payload: { text },
    }),
    buildRequest: (
      text: string,
      query: QueryVector,
      extra: Partial<SearchRequest> = {},
    ): SearchRequest => ({
      text,
      query,
      limit: 10,
      minSimilarity: 0.3,
      ...extra,
    }),
    write: <T>(work: (tx: WriteTransaction) => Promise<T>) => store.withWriteTransaction(work),
    readVectors: (host: Awaited<ReturnType<typeof openHost>>, eventID: string) =>
      store.withReadTransaction((tx) => host.log.derived.read(tx, eventID, 'search.vectors')),
  };
}

test("it finds a subject by the words of its latest event, and never another owner's subject", async () => {
  const ctx = await setupTest();
  const host = await ctx.openHost(null);

  await ctx.write(async (tx) => {
    await host.log.append(
      tx,
      ctx.buildEvent('garden.planted', 'e-1', 'bed-1', 'tomatoes by the fence'),
    );

    await host.log.append(
      tx,
      ctx.buildEvent('garden.planted', 'e-2', 'bed-1', 'beans by the fence'),
    );

    await host.log.append(tx, ctx.buildEvent('shed.stored', 'e-3', 'shelf-1', 'beans in a jar'));
  });

  expect({
    beans: host.garden.readHits(ctx.buildRequest('beans', { kind: 'none', reason: 'no-encoder' })),
    tomatoes: host.garden.readHits(
      ctx.buildRequest('tomatoes', { kind: 'none', reason: 'no-encoder' }),
    ),
  }).toStrictEqual({
    beans: { hits: [{ subject: { type: 'garden.bed', id: 'bed-1' }, score: 1 }], mode: 'keyword' },
    tomatoes: { hits: [], mode: 'keyword' },
  });
});

test('it finds only a subject that holds every word of a request that asks for every word', async () => {
  const ctx = await setupTest();
  const host = await ctx.openHost(null);

  await ctx.write(async (tx) => {
    await host.log.append(tx, ctx.buildEvent('garden.planted', 'e-1', 'bed-1', 'beans and peas'));
    await host.log.append(tx, ctx.buildEvent('garden.planted', 'e-2', 'bed-2', 'beans alone'));
  });

  const found = host.garden.readHits(
    ctx.buildRequest('peas beans', { kind: 'none', reason: 'no-encoder' }, { isEveryWord: true }),
  );

  expect(found).toStrictEqual({
    hits: [{ subject: { type: 'garden.bed', id: 'bed-1' }, score: 2 }],
    mode: 'keyword',
  });
});

test('it finds nothing by words for a request that asks for every word and keeps none', async () => {
  const ctx = await setupTest();
  const host = await ctx.openHost(null);

  await ctx.write((tx) =>
    host.log.append(tx, ctx.buildEvent('garden.planted', 'e-1', 'bed-1', 'Robin sowed beans')),
  );

  const found = host.garden.readHits(
    ctx.buildRequest('Robin', { kind: 'none', reason: 'no-encoder' }, { isEveryWord: true }),
  );

  expect(found).toStrictEqual({ hits: [], mode: 'keyword' });
});

test('it finds none of the forgotten words when its index threw during the forget', async () => {
  const ctx = await setupTest();
  const host = await ctx.openHost(null);

  await ctx.write((tx) =>
    host.log.append(tx, ctx.buildEvent('garden.planted', 'e-1', 'bed-1', 'beans by the gate')),
  );

  ctx.faults.isRemoveBroken = true;

  await ctx.write((tx) => host.log.erase(tx, { eventID: 'e-1' }, { actorID: 'actor-a', atMs: 2 }));

  const found = host.garden.readHits(
    ctx.buildRequest('beans', { kind: 'none', reason: 'no-encoder' }),
  );

  expect({ hits: found.hits, errors: ctx.takeHookErrors().length }).toStrictEqual({
    hits: [],
    errors: 1,
  });
});

test('it never indexes an event whose transaction rolled back', async () => {
  const ctx = await setupTest();
  const host = await ctx.openHost(null);

  const write = ctx.write(async (tx) => {
    await host.log.append(tx, ctx.buildEvent('garden.planted', 'e-1', 'bed-1', 'beans'));

    throw new Error('the action failed after its append');
  });

  await expect(write).rejects.toThrow('the action failed after its append');

  expect(
    host.garden.readHits(ctx.buildRequest('beans', { kind: 'none', reason: 'no-encoder' })),
  ).toStrictEqual({
    hits: [],
    mode: 'keyword',
  });
});

test("it applies keep before the limit, so a hidden subject never takes a visible one's place", async () => {
  const ctx = await setupTest();
  const host = await ctx.openHost(null);

  await ctx.write(async (tx) => {
    await host.log.append(tx, ctx.buildEvent('garden.planted', 'e-1', 'bed-hidden', 'beans beans'));
    await host.log.append(tx, ctx.buildEvent('garden.labelled', 'e-2', 'bed-shown', 'beans'));
  });

  const found = host.garden.readHits(
    ctx.buildRequest(
      'beans',
      { kind: 'none', reason: 'no-encoder' },
      {
        limit: 1,
        isVisible: (subject) => subject.id !== 'bed-hidden',
      },
    ),
  );

  expect(found).toStrictEqual({
    hits: [{ subject: { type: 'garden.bed', id: 'bed-shown' }, score: 1 }],
    mode: 'keyword',
  });
});

test('it leaves the excluded words of a query out of the keyword match and the query vector', async () => {
  const ctx = await setupTest();
  const host = await ctx.openHost(ctx.encoder);

  await ctx.write((tx) =>
    host.log.append(tx, ctx.buildEvent('garden.planted', 'e-1', 'bed-1', 'Robin sowed beans')),
  );

  await host.runWork(1000);

  await waitFor(async () => {
    const ready = await host.garden.encodeQuery('beans');

    expect(ready).toMatchObject({ kind: 'vector' });
  });

  const query = await host.garden.encodeQuery('Robin');

  expect({ query, found: host.garden.readHits(ctx.buildRequest('Robin', query)) }).toStrictEqual({
    query: { kind: 'none', reason: 'no-text' },
    found: { hits: [], mode: 'hybrid', fallback: 'rebuilding' },
  });
});

test('it finds a subject by meaning once its encode work stores it, and says rebuilding before', async () => {
  const ctx = await setupTest();
  const host = await ctx.openHost(ctx.encoder);

  await ctx.write((tx) =>
    host.log.append(tx, ctx.buildEvent('garden.planted', 'e-1', 'bed-1', 'a railway sleeper edge')),
  );

  await host.runWork(1000);

  await waitFor(async () => {
    const ready = await host.garden.encodeQuery('train');

    expect(ready).toMatchObject({ kind: 'vector' });
  });

  const query = await host.garden.encodeQuery('train');

  const before = host.garden.readHits(ctx.buildRequest('train', query));

  await host.runWork(3000);

  expect({ before, after: host.garden.readHits(ctx.buildRequest('train', query)) }).toStrictEqual({
    before: { hits: [], mode: 'hybrid', fallback: 'rebuilding' },
    after: {
      hits: [
        { subject: { type: 'garden.bed', id: 'bed-1' }, similarity: expect.toBeWithin(0.98, 1.02) },
      ],
      mode: 'hybrid',
    },
  });
});

test('it says rebuilding only for a subject the request can see that still waits for its vector', async () => {
  const ctx = await setupTest();
  const host = await ctx.openHost(ctx.encoder);

  await ctx.write((tx) =>
    host.log.append(tx, ctx.buildEvent('garden.planted', 'e-1', 'bed-1', 'a railway sleeper edge')),
  );

  await host.runWork(1000);

  await waitFor(async () => {
    const ready = await host.garden.encodeQuery('train');

    expect(ready).toMatchObject({ kind: 'vector' });
  });

  await host.runWork(3000);

  await ctx.write((tx) =>
    host.log.append(tx, ctx.buildEvent('garden.planted', 'e-2', 'bed-2', 'a boiler by the shed')),
  );

  const query = await host.garden.encodeQuery('train');

  const read = (hidden: string) =>
    host.garden.readHits(
      ctx.buildRequest('train', query, { isVisible: (subject) => subject.id !== hidden }),
    );

  expect({ waitingHidden: read('bed-2'), waitingShown: read('bed-1') }).toStrictEqual({
    waitingHidden: {
      hits: [
        { subject: { type: 'garden.bed', id: 'bed-1' }, similarity: expect.toBeWithin(0.98, 1.02) },
      ],
      mode: 'hybrid',
    },
    waitingShown: { hits: [], mode: 'hybrid', fallback: 'rebuilding' },
  });
});

test('it answers keywords while the encoder loads, and its first round never waits for the load', async () => {
  const ctx = await setupTest();
  const host = await ctx.openHost({ id: 'fake-encoder-1', open: () => new Promise(() => {}) });

  await ctx.write((tx) =>
    host.log.append(tx, ctx.buildEvent('garden.planted', 'e-1', 'bed-1', 'beans')),
  );

  await host.runWork(1000);

  const query = await host.garden.encodeQuery('beans');

  expect({ query, found: host.garden.readHits(ctx.buildRequest('beans', query)) }).toStrictEqual({
    query: { kind: 'none', reason: 'not-ready' },
    found: {
      hits: [{ subject: { type: 'garden.bed', id: 'bed-1' }, score: 1 }],
      mode: 'keyword',
      fallback: 'rebuilding',
    },
  });
});

test('it reports a failed open, answers keywords with encoder-failed, and retries only once the wait after the failure passes', async () => {
  const ctx = await setupTest();

  const host = await ctx.openHost({
    id: 'fake-encoder-1',
    open: () => {
      ctx.opens.count += 1;

      return Promise.reject(new Error('the model folder is empty'));
    },
  });

  await ctx.write((tx) =>
    host.log.append(tx, ctx.buildEvent('garden.planted', 'e-1', 'bed-1', 'beans')),
  );

  await host.runWork(1000);

  await waitFor(() => {
    expect(ctx.reported).toHaveLength(1);
  });

  await host.runWork(31_000);
  await host.runWork(35_999);

  const query = await host.garden.encodeQuery('beans');

  const opensBeforeWait = ctx.opens.count;

  await host.runWork(36_000);

  expect({
    query,
    found: host.garden.readHits(ctx.buildRequest('beans', query)),
    reported: ctx.reported[0],
    opens: [opensBeforeWait, ctx.opens.count],
  }).toStrictEqual({
    query: { kind: 'none', reason: 'failed' },
    found: {
      hits: [{ subject: { type: 'garden.bed', id: 'bed-1' }, score: 1 }],
      mode: 'keyword',
      fallback: 'encoder-failed',
    },
    reported: { kind: 'encoder-open', attempts: 1, detail: 'Error: the model folder is empty' },
    opens: [1, 2],
  });
});

test('it answers encoder-failed while a retry after a failed open is still loading', async () => {
  const ctx = await setupTest();

  const host = await ctx.openHost({
    id: 'fake-encoder-1',
    open: () => {
      ctx.opens.count += 1;

      return ctx.opens.count === 1
        ? Promise.reject(new Error('the model folder is empty'))
        : new Promise(() => {});
    },
  });

  await host.runWork(1000);

  await waitFor(() => {
    expect(ctx.reported).toHaveLength(1);
  });

  await host.runWork(2000);
  await host.runWork(7000);

  const query = await host.garden.encodeQuery('beans');

  expect({ query, opens: ctx.opens.count }).toStrictEqual({
    query: { kind: 'none', reason: 'failed' },
    opens: 2,
  });
});

test('it encodes no query for an owner that declares only keywords', async () => {
  const ctx = await setupTest();
  const host = await ctx.openHost(ctx.encoder);

  await host.runWork(1000);

  await waitFor(async () => {
    const ready = await host.garden.encodeQuery('beans');

    expect(ready).toMatchObject({ kind: 'vector' });
  });

  const encodedBefore = ctx.session.encoded.length;

  const query = await host.search.for('shed').encodeQuery('beans');

  expect({ query, encoded: ctx.session.encoded.length - encodedBefore }).toStrictEqual({
    query: { kind: 'none', reason: 'no-encoder' },
    encoded: 0,
  });
});

test('it stores the texts a batch encoded before its signal aborted, and not the one that stalled', async () => {
  const ctx = await setupTest();

  const gate = Promise.withResolvers<void>();
  const entered = Promise.withResolvers<void>();

  const host = await ctx.openHost({
    id: 'fake-encoder-1',
    open: () =>
      Promise.resolve({
        ...ctx.session,
        encode: async (texts, kind) => {
          if (kind === 'document' && texts.some((text) => text.includes('radiator'))) {
            entered.resolve();

            await gate.promise;
          }

          return ctx.session.encode(texts, kind);
        },
      }),
  });

  await ctx.write((tx) =>
    host.log.append(tx, ctx.buildEvent('garden.planted', 'e-1', 'bed-1', 'the boiler cupboard')),
  );

  await ctx.write((tx) =>
    host.log.append(tx, ctx.buildEvent('garden.planted', 'e-2', 'bed-2', 'the radiator valve')),
  );

  await host.runWork(1000);

  await waitFor(async () => {
    const ready = await host.garden.encodeQuery('beans');

    expect(ready).toMatchObject({ kind: 'vector' });
  });

  const controller = new AbortController();

  const work = host.runWorkUntil(3000, controller.signal);

  await entered.promise;

  controller.abort();

  await work;

  gate.resolve();

  const stored = await Promise.all([ctx.readVectors(host, 'e-1'), ctx.readVectors(host, 'e-2')]);

  expect(stored.map((read) => read.kind)).toStrictEqual(['present', 'missing']);
});

test('it stores the text it is encoding when nixie begins to stop, and starts no other', async () => {
  const ctx = await setupTest();

  const gate = Promise.withResolvers<void>();
  const entered = Promise.withResolvers<void>();

  const host = await ctx.openHost({
    id: 'fake-encoder-1',
    open: () =>
      Promise.resolve({
        ...ctx.session,
        encode: async (texts, kind) => {
          if (kind === 'document' && texts.some((text) => text.includes('boiler'))) {
            entered.resolve();

            await gate.promise;
          }

          return ctx.session.encode(texts, kind);
        },
      }),
  });

  await ctx.write((tx) =>
    host.log.append(tx, ctx.buildEvent('garden.planted', 'e-1', 'bed-1', 'the boiler cupboard')),
  );

  await ctx.write((tx) =>
    host.log.append(tx, ctx.buildEvent('garden.planted', 'e-2', 'bed-2', 'the radiator valve')),
  );

  await host.runWork(1000);

  await waitFor(async () => {
    const ready = await host.garden.encodeQuery('beans');

    expect(ready).toMatchObject({ kind: 'vector' });
  });

  const closing = new AbortController();
  const signal = new AbortController().signal;

  const work = host.runWorkUntil(3000, closing.signal, signal);

  await entered.promise;

  closing.abort();
  gate.resolve();

  await work;

  const stored = await Promise.all([ctx.readVectors(host, 'e-1'), ctx.readVectors(host, 'e-2')]);

  expect(stored.map((read) => read.kind)).toStrictEqual(['present', 'missing']);
});

test('it closes without waiting on a stalled encode, and the late answer writes nothing', async () => {
  const ctx = await setupTest();

  const gate = Promise.withResolvers<void>();
  const entered = Promise.withResolvers<void>();

  const host = await ctx.openHost({
    id: 'fake-encoder-1',
    open: () =>
      Promise.resolve({
        ...ctx.session,
        encode: async (texts, kind) => {
          if (kind === 'document') {
            entered.resolve();

            await gate.promise;
          }

          return ctx.session.encode(texts, kind);
        },
      }),
  });

  await ctx.write((tx) =>
    host.log.append(tx, ctx.buildEvent('garden.planted', 'e-1', 'bed-1', 'the boiler cupboard')),
  );

  await host.runWork(1000);

  await waitFor(async () => {
    const ready = await host.garden.encodeQuery('beans');

    expect(ready).toMatchObject({ kind: 'vector' });
  });

  const work = host.runWork(3000);

  await entered.promise;

  await host.search.close();

  await work;

  gate.resolve();

  await waitFor(() => {
    expect(ctx.session.encoded).toContainEqual({ kind: 'document', text: 'the boiler cupboard' });
  });

  const vectors = await ctx.readVectors(host, 'e-1');

  expect({ vectors, writes: host.transactions.writes }).toStrictEqual({
    vectors: { kind: 'missing' },
    writes: 0,
  });
});

test('it ends work whose encode stalls once its signal aborts, and keeps the subject waiting', async () => {
  const ctx = await setupTest();

  const gate = Promise.withResolvers<void>();
  const entered = Promise.withResolvers<void>();

  const host = await ctx.openHost({
    id: 'fake-encoder-1',
    open: () =>
      Promise.resolve({
        ...ctx.session,
        encode: async (texts, kind) => {
          if (kind === 'document') {
            entered.resolve();

            await gate.promise;
          }

          return ctx.session.encode(texts, kind);
        },
      }),
  });

  await ctx.write((tx) =>
    host.log.append(tx, ctx.buildEvent('garden.planted', 'e-1', 'bed-1', 'the boiler cupboard')),
  );

  await host.runWork(1000);

  await waitFor(async () => {
    const ready = await host.garden.encodeQuery('beans');

    expect(ready).toMatchObject({ kind: 'vector' });
  });

  const controller = new AbortController();

  const work = host.runWorkUntil(3000, controller.signal);

  await entered.promise;

  controller.abort();

  await work;

  gate.resolve();

  await waitFor(() => {
    expect(ctx.session.encoded).toContainEqual({ kind: 'document', text: 'the boiler cupboard' });
  });

  const query = await host.garden.encodeQuery('heating');

  expect({
    found: host.garden.readHits(ctx.buildRequest('', query)),
    writes: host.transactions.writes,
  }).toStrictEqual({ found: { hits: [], mode: 'hybrid', fallback: 'rebuilding' }, writes: 0 });
});

test('it keeps a subject waiting for vectors when the write that stored them rolls back', async () => {
  const ctx = await setupTest();
  const host = await ctx.openHost(ctx.encoder);

  await ctx.write((tx) =>
    host.log.append(tx, ctx.buildEvent('garden.planted', 'e-1', 'bed-1', 'the boiler cupboard')),
  );

  await host.runWork(1000);

  await waitFor(() => {
    expect(ctx.opens.count).toBe(1);
  });

  const work = host.runWorkFailingWrite(3000);

  await expect(work).rejects.toThrow('the disk is full');

  const query = await host.garden.encodeQuery('heating');

  expect({
    stored: await ctx.readVectors(host, 'e-1'),
    found: host.garden.readHits(ctx.buildRequest('', query)),
  }).toStrictEqual({
    stored: { kind: 'missing' },
    found: { hits: [], mode: 'hybrid', fallback: 'rebuilding' },
  });
});

test('it loads stored vectors in its first round after a restart, though the encoder fails to open', async () => {
  const ctx = await setupTest();
  const first = await ctx.openHost(ctx.encoder);

  await ctx.write((tx) =>
    first.log.append(tx, ctx.buildEvent('garden.planted', 'e-1', 'bed-1', 'the boiler cupboard')),
  );

  await first.runWork(1000);

  await waitFor(() => {
    expect(ctx.opens.count).toBe(1);
  });

  await first.runWork(3000);

  const query = await first.garden.encodeQuery('heating');

  await first.search.close();

  const restarted = await ctx.openHost({
    id: 'fake-encoder-1',
    open: () => Promise.reject(new Error('the model folder is empty')),
  });

  await restarted.runWork(5000);

  expect(restarted.garden.readHits(ctx.buildRequest('', query))).toStrictEqual({
    hits: [
      { subject: { type: 'garden.bed', id: 'bed-1' }, similarity: expect.toBeWithin(0.98, 1.02) },
    ],
    mode: 'hybrid',
  });
});

test('it finds by meaning after a restart from stored vectors, encoding no stored text again', async () => {
  const ctx = await setupTest();
  const first = await ctx.openHost(ctx.encoder);

  await ctx.write((tx) =>
    first.log.append(tx, ctx.buildEvent('garden.planted', 'e-1', 'bed-1', 'the boiler cupboard')),
  );

  await first.runWork(1000);

  await waitFor(() => {
    expect(ctx.opens.count).toBe(1);
  });

  await first.runWork(3000);
  await first.search.close();

  const encodedBefore = ctx.session.encoded.length;

  const restarted = await ctx.openHost(ctx.encoder);

  await restarted.runWork(5000);

  await waitFor(async () => {
    const ready = await restarted.garden.encodeQuery('heating');

    expect(ready).toMatchObject({ kind: 'vector' });
  });

  const query = await restarted.garden.encodeQuery('heating');

  expect({
    found: restarted.garden.readHits(ctx.buildRequest('', query)),
    documents: ctx.session.encoded.slice(encodedBefore).filter((text) => text.kind === 'document'),
  }).toStrictEqual({
    found: {
      hits: [
        { subject: { type: 'garden.bed', id: 'bed-1' }, similarity: expect.toBeWithin(0.98, 1.02) },
      ],
      mode: 'hybrid',
    },
    documents: [],
  });
});

test("#for feeds an owner's index only from the owner's own kinds", async () => {
  const ctx = await setupTest();
  const host = await ctx.openHost(null);

  expect([host.garden.feed.kinds, host.search.for('shed').feed.kinds]).toStrictEqual([
    ['garden.planted', 'garden.tagged', 'garden.labelled'],
    ['shed.stored'],
  ]);
});

test('it loads stored vectors in its next round after a read that failed', async () => {
  const ctx = await setupTest();
  const first = await ctx.openHost(ctx.encoder);

  await ctx.write((tx) =>
    first.log.append(tx, ctx.buildEvent('garden.planted', 'e-1', 'bed-1', 'the boiler cupboard')),
  );

  await first.runWork(1000);

  await waitFor(() => {
    expect(ctx.opens.count).toBe(1);
  });

  await first.runWork(3000);

  const query = await first.garden.encodeQuery('heating');

  await first.search.close();

  const restarted = await ctx.openHost({
    id: 'fake-encoder-1',
    open: () => Promise.reject(new Error('the model folder is empty')),
  });

  await restarted.runWorkFailingRead(5000).catch(() => {});
  await restarted.runWork(7000);

  expect(restarted.garden.readHits(ctx.buildRequest('', query))).toStrictEqual({
    hits: [
      { subject: { type: 'garden.bed', id: 'bed-1' }, similarity: expect.toBeWithin(0.98, 1.02) },
    ],
    mode: 'hybrid',
  });
});

test('it encodes a subject again at a restart when its stored vectors are unreadable', async () => {
  const ctx = await setupTest();
  const first = await ctx.openHost(ctx.encoder);

  await ctx.write((tx) =>
    first.log.append(tx, ctx.buildEvent('garden.planted', 'e-1', 'bed-1', 'the boiler cupboard')),
  );

  await first.runWork(1000);

  await waitFor(() => {
    expect(ctx.opens.count).toBe(1);
  });

  await first.runWork(3000);
  await first.search.close();

  await seedDamagedDerived(ctx.store, 'e-1', 'search.vectors');

  const encodedBefore = ctx.session.encoded.length;

  const restarted = await ctx.openHost(ctx.encoder);

  await restarted.runWork(5000);

  await waitFor(async () => {
    const ready = await restarted.garden.encodeQuery('heating');

    expect(ready).toMatchObject({ kind: 'vector' });
  });

  await restarted.runWork(7000);

  const query = await restarted.garden.encodeQuery('heating');

  expect({
    found: restarted.garden.readHits(ctx.buildRequest('', query)),
    documents: ctx.session.encoded.slice(encodedBefore).filter((text) => text.kind === 'document'),
  }).toStrictEqual({
    found: {
      hits: [
        { subject: { type: 'garden.bed', id: 'bed-1' }, similarity: expect.toBeWithin(0.98, 1.02) },
      ],
      mode: 'hybrid',
    },
    documents: [{ kind: 'document', text: 'the boiler cupboard' }],
  });
});

test('it checks stored vectors in read transactions of 32 subjects each', async () => {
  const ctx = await setupTest();

  const host = await ctx.openHost({
    id: 'fake-encoder-1',
    open: () => Promise.reject(new Error('the model folder is empty')),
  });

  for (const index of Array.from({ length: 70 }, (_, position) => position)) {
    await ctx.write((tx) =>
      host.log.append(
        tx,
        ctx.buildEvent('garden.planted', `e-${index}`, `bed-${index}`, 'the boiler cupboard'),
      ),
    );
  }

  await host.runWork(1000);

  expect(host.transactions.reads).toBe(3);
});

test('it checks the rest of the stored vectors in its next round when a round aborts between reads', async () => {
  const ctx = await setupTest();
  const first = await ctx.openHost(ctx.encoder);

  for (const index of Array.from({ length: 40 }, (_, position) => position)) {
    await ctx.write((tx) =>
      first.log.append(
        tx,
        ctx.buildEvent('garden.planted', `e-${index}`, `bed-${index}`, 'the boiler cupboard'),
      ),
    );
  }

  await first.runWork(1000);

  await waitFor(() => {
    expect(ctx.opens.count).toBe(1);
  });

  await first.runWork(3000);
  await first.runWork(5000);
  await first.runWork(7000);

  const query = await first.garden.encodeQuery('heating');

  await first.search.close();

  const restarted = await ctx.openHost({
    id: 'fake-encoder-1',
    open: () => Promise.reject(new Error('the model folder is empty')),
  });

  await restarted.runWorkAbortingAfterRead(9000);

  const afterAbort = restarted.garden.readHits(ctx.buildRequest('', query, { limit: 50 }));

  await restarted.runWork(11_000);

  const afterNext = restarted.garden.readHits(ctx.buildRequest('', query, { limit: 50 }));

  expect([afterAbort, afterNext].map((found) => [found.hits.length, found.fallback])).toStrictEqual(
    [
      [32, 'rebuilding'],
      [40, undefined],
    ],
  );
});

test('it keeps a subject waiting at a restart when its stored vectors came from another encoder', async () => {
  const ctx = await setupTest();
  const first = await ctx.openHost(ctx.encoder);

  await ctx.write((tx) =>
    first.log.append(tx, ctx.buildEvent('garden.planted', 'e-1', 'bed-1', 'the boiler cupboard')),
  );

  await first.runWork(1000);

  await waitFor(() => {
    expect(ctx.opens.count).toBe(1);
  });

  await first.runWork(3000);

  const query = await first.garden.encodeQuery('heating');

  await first.search.close();

  const restarted = await ctx.openHost({
    id: 'fake-encoder-2',
    open: () => Promise.reject(new Error('the model folder is empty')),
  });

  await restarted.runWork(5000);

  expect(restarted.garden.readHits(ctx.buildRequest('', query))).toStrictEqual({
    hits: [],
    mode: 'hybrid',
    fallback: 'rebuilding',
  });
});

test('it stores nothing for a subject forgotten while its text was encoding', async () => {
  const ctx = await setupTest();

  const gate = Promise.withResolvers<void>();
  const entered = Promise.withResolvers<void>();

  const host = await ctx.openHost({
    id: 'fake-encoder-1',
    open: () =>
      Promise.resolve({
        ...ctx.session,
        encode: async (texts, kind) => {
          if (kind === 'document') {
            entered.resolve();

            await gate.promise;
          }

          return ctx.session.encode(texts, kind);
        },
      }),
  });

  await ctx.write((tx) =>
    host.log.append(tx, ctx.buildEvent('garden.planted', 'e-1', 'bed-1', 'the boiler cupboard')),
  );

  await host.runWork(1000);

  await waitFor(async () => {
    const ready = await host.garden.encodeQuery('beans');

    expect(ready).toMatchObject({ kind: 'vector' });
  });

  const work = host.runWork(3000);

  await entered.promise;

  await ctx.write((tx) =>
    host.log.erase(
      tx,
      { subject: { type: 'garden.bed', id: 'bed-1' } },
      { actorID: 'actor-a', atMs: 2 },
    ),
  );

  gate.resolve();

  await work;

  const vectors = await ctx.readVectors(host, 'e-1');

  expect(vectors).toStrictEqual({ kind: 'missing' });
});

test('it discards vectors of older text when the subject changed while they encoded, and encodes the newer next', async () => {
  const ctx = await setupTest();

  const gate = Promise.withResolvers<void>();
  const entered = Promise.withResolvers<void>();
  let isGated = true;

  const host = await ctx.openHost({
    id: 'fake-encoder-1',
    open: () =>
      Promise.resolve({
        ...ctx.session,
        encode: async (texts, kind) => {
          if (isGated && kind === 'document') {
            entered.resolve();

            await gate.promise;
          }

          return ctx.session.encode(texts, kind);
        },
      }),
  });

  await ctx.write((tx) =>
    host.log.append(tx, ctx.buildEvent('garden.planted', 'e-1', 'bed-1', 'the boiler cupboard')),
  );

  await host.runWork(1000);

  await waitFor(async () => {
    const ready = await host.garden.encodeQuery('beans');

    expect(ready).toMatchObject({ kind: 'vector' });
  });

  const work = host.runWork(3000);

  await entered.promise;

  await ctx.write((tx) =>
    host.log.append(tx, ctx.buildEvent('garden.planted', 'e-2', 'bed-1', 'a rail fence')),
  );

  isGated = false;

  gate.resolve();

  await work;

  await host.runWork(5000);

  const query = await host.garden.encodeQuery('train');

  expect({
    older: await ctx.readVectors(host, 'e-1'),
    found: host.garden.readHits(ctx.buildRequest('', query)),
  }).toStrictEqual({
    older: { kind: 'missing' },
    found: {
      hits: [
        { subject: { type: 'garden.bed', id: 'bed-1' }, similarity: expect.toBeWithin(0.98, 1.02) },
      ],
      mode: 'hybrid',
    },
  });
});

test('it drops a subject whose latest event alone is erased, the same live as after a replay', async () => {
  const ctx = await setupTest();
  const live = await ctx.openHost(null);

  await ctx.write(async (tx) => {
    await live.log.append(tx, ctx.buildEvent('garden.planted', 'e-1', 'bed-1', 'beans'));
    await live.log.append(tx, ctx.buildEvent('garden.planted', 'e-2', 'bed-1', 'beans and peas'));
    await live.log.erase(tx, { eventID: 'e-2' }, { actorID: 'actor-a', atMs: 2 });
  });

  const replayed = await ctx.openHost(null);

  const request = ctx.buildRequest('beans', { kind: 'none', reason: 'no-encoder' });

  expect({
    live: live.garden.readHits(request),
    replayed: replayed.garden.readHits(request),
  }).toStrictEqual({
    live: { hits: [], mode: 'keyword' },
    replayed: { hits: [], mode: 'keyword' },
  });
});

test('it finds a subject by meaning after a forget takes the vectors of another that matched as well', async () => {
  const ctx = await setupTest();
  const host = await ctx.openHost(ctx.encoder);

  await ctx.write(async (tx) => {
    await host.log.append(tx, ctx.buildEvent('garden.planted', 'e-1', 'bed-1', 'railway'));
    await host.log.append(tx, ctx.buildEvent('garden.planted', 'e-2', 'bed-2', 'rail'));
  });

  await host.runWork(1000);

  await waitFor(async () => {
    const ready = await host.garden.encodeQuery('train');

    expect(ready).toMatchObject({ kind: 'vector' });
  });

  await host.runWork(3000);
  await ctx.write((tx) => host.log.erase(tx, { eventID: 'e-1' }, { actorID: 'actor-a', atMs: 2 }));

  const query = await host.garden.encodeQuery('train');

  expect(host.garden.readHits(ctx.buildRequest('train', query))).toStrictEqual({
    hits: [
      { subject: { type: 'garden.bed', id: 'bed-2' }, similarity: expect.toBeWithin(0.98, 1.02) },
    ],
    mode: 'hybrid',
  });
});

test('it keeps a subject whose older event alone is erased, the same live as after a replay', async () => {
  const ctx = await setupTest();
  const live = await ctx.openHost(null);

  await ctx.write(async (tx) => {
    await live.log.append(tx, ctx.buildEvent('garden.planted', 'e-1', 'bed-1', 'beans'));
    await live.log.append(tx, ctx.buildEvent('garden.planted', 'e-2', 'bed-1', 'beans and peas'));
    await live.log.erase(tx, { eventID: 'e-1' }, { actorID: 'actor-a', atMs: 2 });
  });

  const replayed = await ctx.openHost(null);

  const request = ctx.buildRequest('peas', { kind: 'none', reason: 'no-encoder' });
  const hit = { subject: { type: 'garden.bed', id: 'bed-1' }, score: 1 };

  expect({
    live: live.garden.readHits(request),
    replayed: replayed.garden.readHits(request),
  }).toStrictEqual({
    live: { hits: [hit], mode: 'keyword' },
    replayed: { hits: [hit], mode: 'keyword' },
  });
});

test('it reports a visible text that failed to encode without counting it as rebuilding', async () => {
  const ctx = await setupTest();
  const host = await ctx.openHost(ctx.encoder);

  await ctx.write((tx) =>
    host.log.append(tx, ctx.buildEvent('garden.planted', 'e-1', 'bed-1', 'an unreadable boiler')),
  );

  await host.runWork(1000);

  await waitFor(() => {
    expect(ctx.opens.count).toBe(1);
  });

  await host.runWork(3000);

  const query = await host.garden.encodeQuery('heating');

  const request = ctx.buildRequest('', query);

  expect({
    found: host.garden.readHits(request),
    hidden: host.garden.readHits({ ...request, isVisible: () => false }),
    reported: ctx.reported,
  }).toStrictEqual({
    found: { hits: [], mode: 'hybrid', hasFailedDocuments: true },
    hidden: { hits: [], mode: 'hybrid' },
    reported: [{ kind: 'document-encode', eventID: 'e-1', detail: 'Error' }],
  });
});

test('it answers encoder-failed and reports the error when the encoder fails on the query', async () => {
  const ctx = await setupTest();
  const host = await ctx.openHost(ctx.encoder);

  await host.runWork(1000);

  await waitFor(() => {
    expect(ctx.opens.count).toBe(1);
  });

  const query = await host.garden.encodeQuery('unreadable beans');

  expect({ query, reported: ctx.reported }).toStrictEqual({
    query: { kind: 'none', reason: 'failed' },
    reported: [{ kind: 'query-encode', owner: 'garden', detail: 'Error' }],
  });
});

test('it closes the encoder session when the search closes', async () => {
  const ctx = await setupTest();
  const host = await ctx.openHost(ctx.encoder);

  await host.runWork(1000);

  await waitFor(async () => {
    const ready = await host.garden.encodeQuery('beans');

    expect(ready).toMatchObject({ kind: 'vector' });
  });

  await host.search.close();

  expect(ctx.session.isClosed()).toBeTrue();
});

test('it reports and leaves out an event whose text the declaration cannot read, and keeps indexing', async () => {
  const ctx = await setupTest();
  const host = await ctx.openHost(null);

  await ctx.write((tx) =>
    host.log.append(tx, ctx.buildEvent('garden.tagged', 'e-1', 'bed-1', 'beans')),
  );

  await ctx.write((tx) =>
    host.log.append(tx, ctx.buildEvent('garden.planted', 'e-2', 'bed-2', 'beans')),
  );

  const found = host.garden.readHits(
    ctx.buildRequest('beans', { kind: 'none', reason: 'no-encoder' }),
  );

  expect({ found, reported: ctx.reported }).toStrictEqual({
    found: { hits: [{ subject: { type: 'garden.bed', id: 'bed-2' }, score: 1 }], mode: 'keyword' },
    reported: [{ kind: 'declaration-text', eventID: 'e-1', detail: 'TypeError' }],
  });
});

test('it replays past an event whose text the declaration cannot read', async () => {
  const ctx = await setupTest();
  const first = await ctx.openHost(null);

  await ctx.write(async (tx) => {
    await first.log.append(tx, ctx.buildEvent('garden.tagged', 'e-1', 'bed-1', 'beans'));
    await first.log.append(tx, ctx.buildEvent('garden.planted', 'e-2', 'bed-2', 'beans'));
  });

  const replayed = await ctx.openHost(null);

  const found = replayed.garden.readHits(
    ctx.buildRequest('beans', { kind: 'none', reason: 'no-encoder' }),
  );

  expect(found).toStrictEqual({
    hits: [{ subject: { type: 'garden.bed', id: 'bed-2' }, score: 1 }],
    mode: 'keyword',
  });
});

test('it refuses a scope for an owner that declares no search', async () => {
  const ctx = await setupTest();
  const host = await ctx.openHost(null);

  expect(() => host.search.for('pond')).toThrow(
    'pond declares no search; add its declarations to the search options',
  );
});

test('it leaves a subject with an empty list of texts to encode out of the encode work, so search never says rebuilding for it', async () => {
  const ctx = await setupTest();
  const host = await ctx.openHost(ctx.encoder);

  await host.runWork(1000);

  await waitFor(async () => {
    const ready = await host.garden.encodeQuery('beans');

    expect(ready).toMatchObject({ kind: 'vector' });
  });

  await ctx.write((tx) =>
    host.log.append(tx, {
      eventID: 'e-1',
      atMs: 1,
      actorID: 'actor-a',
      kind: 'garden.labelled',
      subject: { type: 'garden.bed', id: 'bed-1' },
      payload: { text: 'beans', phrases: [] },
    }),
  );

  const query = await host.garden.encodeQuery('beans');

  expect(host.garden.readHits(ctx.buildRequest('beans', query))).toStrictEqual({
    hits: [{ subject: { type: 'garden.bed', id: 'bed-1' }, score: 1 }],
    mode: 'hybrid',
  });
});

test('it closes every keyword index it opened when a later one fails to open', () => {
  const opened: { opens: number; closes: number[] } = { opens: 0, closes: [] };

  const openKeywordIndex = () => {
    opened.opens += 1;

    const place = opened.opens;

    if (place === 3) {
      throw new Error('the keyword index would not open');
    }

    const index = buildFakeKeywordIndex();

    return {
      ...index,
      close: () => {
        opened.closes.push(place);
        index.close();
      },
    };
  };

  expect(() =>
    createSearch({
      owners: [
        { owner: 'garden', declarations: [{ kind: 'garden.noted', keywords: () => 'beans' }] },
        { owner: 'shed', declarations: [{ kind: 'shed.noted', keywords: () => 'jars' }] },
        { owner: 'pond', declarations: [{ kind: 'pond.noted', keywords: () => 'frogs' }] },
      ],
      openKeywordIndex,
      encoder: null,
      report: () => {},
    }),
  ).toThrow('the keyword index would not open');

  expect(opened).toStrictEqual({ opens: 3, closes: [1, 2] });
});

test('it still closes the other keyword indexes when a close after a failed open throws, and keeps the open error as the cause', async () => {
  const opened: { opens: number; closes: number[] } = { opens: 0, closes: [] };

  const openKeywordIndex = () => {
    opened.opens += 1;

    const place = opened.opens;

    if (place === 3) {
      throw new Error('the keyword index would not open');
    }

    const index = buildFakeKeywordIndex();

    return {
      ...index,
      close: () => {
        opened.closes.push(place);
        index.close();

        if (place === 1) {
          throw new Error('the keyword index would not close');
        }
      },
    };
  };

  const attempt = Promise.try(() =>
    createSearch({
      owners: [
        { owner: 'garden', declarations: [{ kind: 'garden.noted', keywords: () => 'beans' }] },
        { owner: 'shed', declarations: [{ kind: 'shed.noted', keywords: () => 'jars' }] },
        { owner: 'pond', declarations: [{ kind: 'pond.noted', keywords: () => 'frogs' }] },
      ],
      openKeywordIndex,
      encoder: null,
      report: () => {},
    }),
  );

  await expect(attempt).rejects.toMatchObject({
    name: 'AggregateError',
    message: expect.stringContaining('the keyword index would not open'),
    errors: [expect.objectContaining({ message: 'the keyword index would not close' })],
    cause: expect.objectContaining({ message: 'the keyword index would not open' }),
  });

  expect(opened).toStrictEqual({ opens: 3, closes: [1, 2] });
});

test('it closes every keyword index on close even when one close throws, and rejects with that error', async () => {
  const opened: { opens: number; closes: number[] } = { opens: 0, closes: [] };

  const openKeywordIndex = () => {
    opened.opens += 1;

    const place = opened.opens;
    const index = buildFakeKeywordIndex();

    return {
      ...index,
      close: () => {
        opened.closes.push(place);
        index.close();

        if (place === 1) {
          throw new Error('the keyword index would not close');
        }
      },
    };
  };

  const search = createSearch({
    owners: [
      { owner: 'garden', declarations: [{ kind: 'garden.noted', keywords: () => 'beans' }] },
      { owner: 'shed', declarations: [{ kind: 'shed.noted', keywords: () => 'jars' }] },
    ],
    openKeywordIndex,
    encoder: null,
    report: () => {},
  });

  const [closed] = await Promise.allSettled([search.close()]);

  expect(closed).toMatchObject({
    status: 'rejected',
    reason: expect.objectContaining({ message: 'the keyword index would not close' }),
  });

  expect(opened).toStrictEqual({ opens: 2, closes: [1, 2] });
});
