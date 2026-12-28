import { expect, test } from 'bun:test';
import { openLocalKeyRing } from '@heynixie/events';
import { createInstallation, defineFeature } from '@heynixie/kernel';
import type { Service, SubjectRef } from '@heynixie/kernel';
import {
  buildTestPlan,
  createTestIDs,
  manualClock,
  startTestHost,
} from '@heynixie/kernel/test-utils';
import { createTestStore } from '@heynixie/storage/test-utils';
import { buildSearchGarden } from '../test-utils/build-search-garden.ts';
import { buildFakeEncoderSession, buildFakeKeywordIndex } from '../test-utils/index.ts';
import type { Encoder, KeywordIndex } from '../types.ts';
import type { SearchService } from './create-search-service.ts';
import { search } from './search.ts';

async function setupTest() {
  const opened: { closed: boolean }[] = [];

  const session = buildFakeEncoderSession({
    meanings: { tomatoes: 1, salad: 1, sunny: 2, bright: 2 },
  });

  const encoder: Encoder = { id: 'fake-encoder-1', open: () => Promise.resolve(session) };

  const openKeywordIndex = (): KeywordIndex => {
    const index = buildFakeKeywordIndex();
    const state = { closed: false };

    opened.push(state);

    return {
      ...index,
      close: () => {
        state.closed = true;

        index.close();
      },
    };
  };

  const buildService = () => search.create({ openKeywordIndex, encoder, report: () => {} });
  const garden = buildSearchGarden();
  const service = buildService();

  const host = await startTestHost({ features: [garden.feature], services: [service] });

  return {
    host,
    garden,
    service,
    session,
    opened,
    buildService,
    plant: (note: string, labels: readonly string[]) =>
      host.write(garden.feature, async (tx) => {
        const bed = tx.newSubject('garden.bed');

        await tx.append({
          kind: 'garden.planted',
          subject: bed,

          payload: { note, labels },
        });

        return bed;
      }),
    forget: (bed: SubjectRef) =>
      host.write(garden.feature, (tx) => tx.forget({ type: 'garden.bed', id: bed.id })),
    runEncodeWork: async () => {
      await host.runWorker('search.garden-encode-search');
      await host.runWorker('search.garden-encode-search-labels');
    },
    readLabelHits: async (text: string, minScore: number) => {
      const query = await garden.uses.labels.encodeQuery(text);

      return garden.uses.labels.readHits({ text, query, limit: 5, minScore, minSimilarity: 0.9 });
    },
    readNoteHits: async (text: string) => {
      const query = await garden.uses.notes.encodeQuery(text);

      return garden.uses.notes.readHits({ text, query, limit: 5, minSimilarity: 0.9 });
    },
    startGarden: (services: readonly Service[], built = buildSearchGarden()) =>
      startTestHost({ features: [built.feature], services }),
  };
}

test('it finds a subject by each of its labels alone, so words from two labels bring nothing', async () => {
  const ctx = await setupTest();
  const bed = await ctx.plant('Tomatoes by the fence', ['sunny corner', 'clay soil']);
  const alone = await ctx.readLabelHits('a sunny corner', 2);
  const mixed = await ctx.readLabelHits('sunny clay', 2);

  expect({ alone, mixed }).toStrictEqual({
    alone: { hits: [{ subject: bed, score: 2 }], mode: 'keyword', fallback: 'rebuilding' },
    mixed: { hits: [], mode: 'keyword', fallback: 'rebuilding' },
  });
});

test('it finds a subject by the meaning of one label once the encode work has run', async () => {
  const ctx = await setupTest();
  const bed = await ctx.plant('Tomatoes by the fence', ['sunny corner', 'clay soil']);

  await ctx.runEncodeWork();
  await ctx.runEncodeWork();

  const found = await ctx.readLabelHits('bright', 1);

  expect(found).toStrictEqual({
    hits: [{ subject: bed, similarity: expect.any(Number) }],
    mode: 'hybrid',
  });
});

test("it hands a declaration the event's clear fields beside its payload", async () => {
  const ctx = await setupTest();

  const garden = buildSearchGarden({
    labels: [
      {
        kind: 'garden.planted',
        keywords: (payload, clear) =>
          clear['kind'] === 'herb' && typeof payload['note'] === 'string' ? payload['note'] : null,
      },
    ],
  });

  const host = await ctx.startGarden([ctx.buildService()], garden);

  const plant = (kind: string, note: string) =>
    host.write(garden.feature, async (tx) => {
      const bed = tx.newSubject('garden.bed');

      await tx.append({
        kind: 'garden.planted',
        subject: bed,
        clear: { kind },

        payload: { note },
      });

      return bed;
    });

  const herb = await plant('herb', 'basil by the door');

  await plant('shrub', 'basil coloured box hedge');

  const found = garden.uses.labels.readHits({
    text: 'basil',
    query: { kind: 'none', reason: 'no-text' },
    limit: 5,
    minSimilarity: 0.9,
  });

  expect(found.hits).toStrictEqual([{ subject: herb, score: expect.any(Number) }]);
});

test('it keeps the indexes of one feature apart', async () => {
  const ctx = await setupTest();
  const bed = await ctx.plant('Tomatoes by the fence', ['sunny corner']);
  const notes = await ctx.readNoteHits('sunny');
  const labels = await ctx.readLabelHits('tomatoes', 1);
  const noted = await ctx.readNoteHits('tomatoes');

  expect([notes.hits, labels.hits, noted.hits]).toStrictEqual([
    [],
    [],
    [{ subject: bed, score: 1 }],
  ]);
});

test('it keeps "before" apart from "after" in a use that keeps function words, when every word counts', async () => {
  const ctx = await setupTest();

  const garden = buildSearchGarden({ keepsFunctionWords: true });

  const host = await ctx.startGarden([ctx.buildService()], garden);

  const plant = (note: string) =>
    host.write(garden.feature, async (tx) => {
      const bed = tx.newSubject('garden.bed');

      await tx.append({
        kind: 'garden.planted',
        subject: bed,

        payload: { note, labels: [] },
      });

      return bed;
    });

  const before = await plant('book before dawn');

  await plant('book after dawn');

  const readFound = (text: string) =>
    garden.uses.notes
      .readHits({
        text,
        query: { kind: 'none', reason: 'no-text' },
        limit: 5,
        minSimilarity: 0.9,
        isEveryWord: true,
      })
      .hits.map((hit) => hit.subject);

  expect({ sentence: readFound('book before dawn'), alone: readFound('before') }).toStrictEqual({
    sentence: [before],
    alone: [before],
  });
});

test('it finds "book after dawn" for "book before dawn" in a use that drops function words', async () => {
  const ctx = await setupTest();
  const before = await ctx.plant('book before dawn', []);
  const after = await ctx.plant('book after dawn', []);

  const found = ctx.garden.uses.notes.readHits({
    text: 'book before dawn',
    query: { kind: 'none', reason: 'no-text' },
    limit: 5,
    minSimilarity: 0.9,
    isEveryWord: true,
  });

  expect(found.hits.map((hit) => hit.subject)).toIncludeSameMembers([before, after]);
});

test('it finds a forgotten subject in neither index', async () => {
  const ctx = await setupTest();
  const bed = await ctx.plant('Tomatoes by the fence', ['sunny corner']);

  await ctx.runEncodeWork();
  await ctx.runEncodeWork();
  await ctx.forget(bed);

  const notes = await ctx.readNoteHits('tomatoes salad');
  const labels = await ctx.readLabelHits('sunny', 1);

  expect([notes.hits, labels.hits]).toStrictEqual([[], []]);
});

test('it encodes while all of nixie is paused', async () => {
  const ctx = await setupTest();

  await ctx.plant('Tomatoes by the fence', ['sunny corner']);
  await ctx.host.capability().act('kernel.pause', {});
  await ctx.runEncodeWork();
  await ctx.runEncodeWork();

  expect(ctx.session.encoded).toIncludeSameMembers([
    { text: 'Tomatoes by the fence', kind: 'document' },
    { text: 'sunny corner', kind: 'document' },
  ]);
});

test('it refuses a feature whose code reads past what the service may use', async () => {
  const ctx = await setupTest();

  const garden = buildSearchGarden();

  const narrowed: SearchService = {
    ...ctx.buildService(),
    access: { read: () => ({}), write: (tx) => ({ afterCommit: tx.afterCommit }) },
  };

  const host = await ctx.startGarden([narrowed], garden);

  await host.write(garden.feature, async (tx) => {
    await tx.append({
      kind: 'garden.planted',
      subject: tx.newSubject('garden.bed'),

      payload: { note: 'Tomatoes by the fence', labels: [] },
    });
  });

  await expect(host.runWorker('search.garden-encode-search')).rejects.toThrow(
    /the search service may not use derived of a feature's transaction/u,
  );
});

test.each([
  [
    'two unnamed uses of one feature',
    {
      labels: [{ kind: 'garden.planted', keywords: () => null }],
      name: undefined,
    },
    /garden is listed twice/u,
  ],
  [
    "a kind that is not the feature's own",
    { labels: [{ kind: 'shed.stored', keywords: () => null }], name: 'labels' },
    /garden declares shed\.stored, which is not its own kind/u,
  ],
])('it refuses to start %s', async (_label, declared, issue) => {
  const ctx = await setupTest();

  const kit = defineFeature<object>()({
    name: 'garden',
    subjects: { bed: { shortIDPrefix: 'bed', forget: 'plain' } },
    migrations: [],
    uses: {
      notes: search.use({ declarations: [{ kind: 'garden.planted', keywords: () => null }] }),
      labels: search.use({
        ...(declared.name === undefined ? {} : { name: declared.name }),
        declarations: declared.labels,
      }),
    },
  });

  const starting = startTestHost({
    features: [kit.feature({ operations: {} })],
    services: [ctx.buildService()],
  });

  await expect(starting).rejects.toThrow(issue);
});

test('it closes the keyword indexes it built when the host stops', async () => {
  const ctx = await setupTest();

  await ctx.host.host.stop({ graceMs: 0 });

  expect(ctx.opened).toIncludeAllMembers([{ closed: true }]);
  expect(ctx.opened).not.toIncludeAnyMembers([{ closed: false }]);
});

test('it closes the keyword indexes that staging opened, once the distribution closes it', async () => {
  const ctx = await setupTest();

  const before = ctx.opened.length;
  const service = ctx.buildService();

  const store = await createTestStore([]);

  const created = await createInstallation(store, {
    keyRing: openLocalKeyRing(Uint8Array.from({ length: 32 }, (_, index) => index + 3)),
    clock: manualClock(0),
    ids: createTestIDs(),
    roles: { owner: 'Owner' },
    build: () => ({
      plan: buildTestPlan({ features: [buildSearchGarden().feature], services: [service] }),
      imports: [],
    }),
  });

  await service.close();

  expect(created.kind).toBe('created');
  expect(ctx.opened.slice(before)).toStrictEqual([{ closed: true }, { closed: true }]);
});

test('it closes the keyword indexes of a refused start, once the distribution closes it', async () => {
  const ctx = await setupTest();

  const before = ctx.opened.length;
  const service = ctx.buildService();
  const system = defineFeature<object>()({ name: 'system', subjects: {}, migrations: [] });

  const starting = startTestHost({
    features: [buildSearchGarden().feature, system.feature({ operations: {} })],
    services: [service],
  });

  await Promise.allSettled([starting]);
  await service.close();

  expect(ctx.opened.slice(before)).toStrictEqual([{ closed: true }, { closed: true }]);
});

test('it closes the search it replaces when the kernel builds its projections again', async () => {
  const ctx = await setupTest();

  const before = ctx.opened.length;
  const service = ctx.buildService();
  const garden = buildSearchGarden();
  const uses = Object.values(garden.uses).map((use) => ({ feature: 'garden', use }));

  service.inMemory?.(uses);
  service.inMemory?.(uses);

  await service.close();

  expect(ctx.opened.slice(before)).toStrictEqual([
    { closed: true },
    { closed: true },
    { closed: true },
    { closed: true },
  ]);
});

test('it closes nothing and resolves when the distribution closes a search it never built', async () => {
  const ctx = await setupTest();

  const before = ctx.opened.length;

  await ctx.buildService().close();

  expect(ctx.opened.slice(before)).toStrictEqual([]);
});
