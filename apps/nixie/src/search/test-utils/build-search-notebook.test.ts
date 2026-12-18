import { expect, test } from 'bun:test';
import type { SubjectRef } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { search } from '@heynixie/search';
import type { Encoder, SearchFailure } from '@heynixie/search';
import { openKeywordIndex } from '@heynixie/store-sqlite';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { buildScriptedEncoder } from './build-scripted-encoder.ts';
import { buildSearchNotebook } from './build-search-notebook.ts';
import type { NotebookName } from './build-search-notebook.ts';

// Two features opt in to search, so a test can check that one owner's search never finds the
// other's notes. Each restart builds fresh features and a fresh search, as a new process would.
async function setupTest(encoder: Encoder | null) {
  const reported: SearchFailure[] = [];

  const buildParts = (next: Encoder | null) => {
    const notes = buildSearchNotebook('notes');
    const pins = buildSearchNotebook('pins');

    const searching = search({
      openKeywordIndex,
      encoder: next,
      report: (failure) => {
        reported.push(failure);
      },
    });

    return {
      searchables: { notes: notes.notes, pins: pins.notes },
      features: [notes.feature, pins.feature] as const,
      services: [searching],
    };
  };

  const first = buildParts(encoder);

  const testHost = await startTestHost({ features: first.features, services: first.services });

  const wrap = (host: typeof testHost, parts: typeof first) => ({
    reported,
    actWrite: (input: unknown) => host.capability().actUnchecked('notes.write', input),
    write: async (text: string) => {
      const result = await host.capability().actUnchecked('notes.write', { text });

      invariant(result.kind === 'done', 'the note was written');

      const noteID = z.object({ noteID: z.string() }).parse(result.value).noteID;

      return { type: 'notes.note', id: noteID };
    },
    writeFailing: (text: string) =>
      host.capability().actUnchecked('notes.write', { text, fails: true }),
    writePin: (text: string) => host.capability().actUnchecked('pins.write', { text }),
    forget: (note: SubjectRef) => host.capability().actUnchecked('notes.forget', { note }),
    runEncodeWork: () => host.runWorker('search.notes-encode-search'),
    readNoteHits: async (text: string, owner: NotebookName = 'notes') => {
      const scope = parts.searchables[owner];

      const query = await scope.encodeQuery(text);

      return scope.readHits({ text, query, limit: 5, minSimilarity: 0.5 });
    },
    restart: async (next: Encoder | null) => {
      const parts2 = buildParts(next);

      const restarted = await host.restart(parts2.features, parts2.services);

      return wrap(restarted, parts2);
    },
  });

  return wrap(testHost, first);
}

test('it writes a note and returns its id', async () => {
  const ctx = await setupTest(null);
  const written = await ctx.actWrite({ text: 'boiler' });

  expect(written).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: { noteID: expect.any(String) },
    sources: [{ type: 'notes.note', id: expect.any(String) }],
  });
});

test('it fails a write told to fail', async () => {
  const ctx = await setupTest(null);
  const written = await ctx.actWrite({ text: 'boiler', fails: true });

  expect(written).toMatchObject({ kind: 'failed' });
});

test('it answers keyword matches as soon as start returns, while the encoder still loads', async () => {
  const ctx = await setupTest(buildScriptedEncoder({ open: 'never' }).encoder);
  const note = await ctx.write('The boiler service is booked for the 14th');

  await ctx.runEncodeWork();

  const found = await ctx.readNoteHits('boiler service');

  expect(found).toStrictEqual({
    hits: [{ subject: note, score: expect.any(Number) }],
    mode: 'keyword',
    fallback: 'rebuilding',
  });
});

test('it finds a note by meaning once the encode work has stored its vectors', async () => {
  const ctx = await setupTest(buildScriptedEncoder().encoder);
  const note = await ctx.write('The boiler service is booked for the 14th');

  await ctx.runEncodeWork();
  await ctx.runEncodeWork();

  const found = await ctx.readNoteHits('heating');

  expect(found).toStrictEqual({
    hits: [{ subject: note, similarity: expect.any(Number) }],
    mode: 'hybrid',
  });
});

test('it neither finds nor encodes a note whose write rolled back', async () => {
  const scripted = buildScriptedEncoder();

  const ctx = await setupTest(scripted.encoder);

  await ctx.writeFailing('The boiler service is booked for the 14th');
  await ctx.runEncodeWork();
  await ctx.runEncodeWork();

  const found = await ctx.readNoteHits('boiler');

  expect({ found, encoded: scripted.encodedDocuments }).toStrictEqual({
    found: { hits: [], mode: 'hybrid' },
    encoded: [],
  });
});

test('it reuses the stored vectors after a restart, and encodes no note again', async () => {
  const ctx = await setupTest(buildScriptedEncoder().encoder);
  const note = await ctx.write('The boiler service is booked for the 14th');

  await ctx.runEncodeWork();
  await ctx.runEncodeWork();

  const second = buildScriptedEncoder();

  const restarted = await ctx.restart(second.encoder);

  await restarted.runEncodeWork();
  await restarted.runEncodeWork();

  const found = await restarted.readNoteHits('heating');

  expect({ found, encoded: second.encodedDocuments }).toStrictEqual({
    found: { hits: [{ subject: note, similarity: expect.any(Number) }], mode: 'hybrid' },
    encoded: [],
  });
});

test('it encodes each note again after a restart on another encoder model', async () => {
  const ctx = await setupTest(buildScriptedEncoder().encoder);

  await ctx.write('The boiler service is booked for the 14th');
  await ctx.runEncodeWork();
  await ctx.runEncodeWork();

  const other = buildScriptedEncoder({ id: 'scripted-2' });

  const restarted = await ctx.restart(other.encoder);

  await restarted.runEncodeWork();
  await restarted.runEncodeWork();

  expect(other.encodedDocuments).toStrictEqual(['The boiler service is booked for the 14th']);
});

test('it answers keyword matches after a restart before the encoder loads', async () => {
  const ctx = await setupTest(buildScriptedEncoder().encoder);
  const note = await ctx.write('The boiler service is booked for the 14th');

  await ctx.runEncodeWork();
  await ctx.runEncodeWork();

  const restarted = await ctx.restart(buildScriptedEncoder({ open: 'never' }).encoder);
  const found = await restarted.readNoteHits('boiler');

  expect(found).toStrictEqual({
    hits: [{ subject: note, score: expect.any(Number) }],
    mode: 'keyword',
    fallback: 'rebuilding',
  });
});

test('it finds a forgotten note by neither its words nor its meaning', async () => {
  const ctx = await setupTest(buildScriptedEncoder().encoder);
  const note = await ctx.write('The boiler service is booked for the 14th');

  await ctx.runEncodeWork();
  await ctx.runEncodeWork();
  await ctx.forget(note);

  const byWords = await ctx.readNoteHits('boiler');
  const byMeaning = await ctx.readNoteHits('heating');

  expect({ byWords, byMeaning }).toStrictEqual({
    byWords: { hits: [], mode: 'hybrid' },
    byMeaning: { hits: [], mode: 'hybrid' },
  });
});

test('it finds a forgotten note by neither its words nor its meaning after a restart', async () => {
  const ctx = await setupTest(buildScriptedEncoder().encoder);
  const note = await ctx.write('The boiler service is booked for the 14th');

  await ctx.runEncodeWork();
  await ctx.runEncodeWork();
  await ctx.forget(note);

  const second = buildScriptedEncoder();

  const restarted = await ctx.restart(second.encoder);

  await restarted.runEncodeWork();
  await restarted.runEncodeWork();

  const byWords = await restarted.readNoteHits('boiler');
  const byMeaning = await restarted.readNoteHits('heating');

  expect({ byWords, byMeaning, encoded: second.encodedDocuments }).toStrictEqual({
    byWords: { hits: [], mode: 'hybrid' },
    byMeaning: { hits: [], mode: 'hybrid' },
    encoded: [],
  });
});

test('it finds no note forgotten while its text encoded, after a restart', async () => {
  const held = buildScriptedEncoder({ documents: 'held' });

  const ctx = await setupTest(held.encoder);
  const note = await ctx.write('The boiler service is booked for the 14th');

  await ctx.runEncodeWork();

  const encoding = ctx.runEncodeWork();

  await held.waitForHeldDocument();
  await ctx.forget(note);

  held.releaseDocuments();

  await encoding;

  const restarted = await ctx.restart(buildScriptedEncoder().encoder);

  await restarted.runEncodeWork();
  await restarted.runEncodeWork();

  const found = await restarted.readNoteHits('heating');

  expect(found).toStrictEqual({ hits: [], mode: 'hybrid' });
});

test('it commits another write while a text encodes', async () => {
  const held = buildScriptedEncoder({ documents: 'held' });

  const ctx = await setupTest(held.encoder);

  await ctx.write('The boiler service is booked for the 14th');
  await ctx.runEncodeWork();

  const encoding = ctx.runEncodeWork();

  await held.waitForHeldDocument();

  const written = await ctx.write('Ana cannot digest lactose');

  held.releaseDocuments();

  await encoding;

  expect(written).toStrictEqual({ type: 'notes.note', id: expect.any(String) });
});

test("it never finds one owner's notes in another owner's search", async () => {
  const ctx = await setupTest(null);

  await ctx.writePin('The boiler service is booked for the 14th');

  const found = await ctx.readNoteHits('boiler', 'notes');

  expect(found).toStrictEqual({ hits: [], mode: 'keyword' });
});

test('it answers keyword matches and states no limit when no encoder is set', async () => {
  const ctx = await setupTest(null);
  const note = await ctx.write('The boiler service is booked for the 14th');

  await ctx.runEncodeWork();

  const found = await ctx.readNoteHits('boiler');

  expect(found).toStrictEqual({
    hits: [{ subject: note, score: expect.any(Number) }],
    mode: 'keyword',
  });
});

test('it answers keyword matches, states the encoder failed and reports it, when the encoder fails to open', async () => {
  const ctx = await setupTest(buildScriptedEncoder({ open: 'throws' }).encoder);
  const note = await ctx.write('The boiler service is booked for the 14th');

  await ctx.runEncodeWork();
  await ctx.runEncodeWork();

  const found = await ctx.readNoteHits('boiler');

  expect({ found, reported: ctx.reported }).toStrictEqual({
    found: {
      hits: [{ subject: note, score: expect.any(Number) }],
      mode: 'keyword',
      fallback: 'encoder-failed',
    },
    reported: [{ kind: 'encoder-open', attempts: 1, detail: 'Error: the model folder is empty' }],
  });
});

test('it answers keyword matches and states the encoder failed when a query fails to encode', async () => {
  const ctx = await setupTest(buildScriptedEncoder({ queries: 'throw' }).encoder);
  const note = await ctx.write('The boiler service is booked for the 14th');

  await ctx.runEncodeWork();
  await ctx.runEncodeWork();

  const found = await ctx.readNoteHits('boiler');

  expect({ found, reported: ctx.reported }).toStrictEqual({
    found: {
      hits: [{ subject: note, score: expect.any(Number) }],
      mode: 'keyword',
      fallback: 'encoder-failed',
    },
    reported: [{ kind: 'query-encode', owner: 'notes', detail: 'Error' }],
  });
});

test('it reports a note whose text fails to encode, and still finds it by its words', async () => {
  const ctx = await setupTest(buildScriptedEncoder({ documents: 'throw' }).encoder);
  const note = await ctx.write('The boiler service is booked for the 14th');

  await ctx.runEncodeWork();
  await ctx.runEncodeWork();

  const found = await ctx.readNoteHits('boiler');

  expect({ found, reported: ctx.reported }).toStrictEqual({
    found: { hits: [{ subject: note, score: expect.any(Number) }], mode: 'hybrid' },
    reported: [{ kind: 'document-encode', eventID: expect.any(String), detail: 'Error' }],
  });
});
