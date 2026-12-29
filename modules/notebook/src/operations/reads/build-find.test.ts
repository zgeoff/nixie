import { expect, test } from 'bun:test';
import { startNotebookTestHost } from '../../test-utils/start-notebook-test-host.ts';

async function setupTest(options: Parameters<typeof startNotebookTestHost>[0] = {}) {
  const ctx = await startNotebookTestHost(options);

  const beans = await ctx.asAssistant('notebook.write', {
    title: 'Beds',
    body: 'Sow beans under glass.',
    tags: ['garden', 'spring'],
  });

  const jobs = await ctx.asAssistant('notebook.write', {
    title: 'Jobs',
    checklist: [{ text: 'Mend the vent', detail: 'hinge' }],
    tags: ['Garden'],
  });

  return { ...ctx, beans: beans.noteID, jobs: jobs.noteID };
}

test.each([
  ['a word of the title', 'beds', 'beans'],
  ['a tag', 'spring', 'beans'],
  ['a word of the text', 'glass nothing', 'beans'],
  ['a checklist item', 'vent', 'jobs'],
  ['the detail of an item', 'hinge', 'jobs'],
] as const)('it finds a note by %s', async (_what, query, which) => {
  const ctx = await setupTest();
  const found = await ctx.asAssistant('notebook.find', { query, by: 'words' });

  expect({ ids: found.notes.map((note) => note.noteID), by: found.searchedBy }).toStrictEqual({
    ids: [ctx[which]],
    by: 'words',
  });
});

test.each([1, 11, 21])(
  'it scrubs a note before it cuts the text around the match, %i characters into a secret',
  async (shown) => {
    const ctx = await startNotebookTestHost();

    const gap = 'a'.repeat(48 - shown);

    await ctx.asAssistant('notebook.write', {
      title: 'After',
      body: `parsnips ${gap} marrow-bean-51-trellis by the old shed`,
    });

    await ctx.asAssistant('notebook.write', {
      title: 'Before',
      body: `by the old shed in the yard marrow-bean-51-trellis ${gap} radishes`,
    });

    ctx.writeSecret('marrow-bean-51-trellis');

    const after = await ctx.asAssistant('notebook.find', { query: 'parsnips', by: 'words' });
    const before = await ctx.asAssistant('notebook.find', { query: 'radishes', by: 'words' });

    expect([after, before].map((found) => found.notes.map((note) => note.match))).toStrictEqual([
      [`parsnips ${gap} ${'[secret removed] by the old shed'.slice(0, shown)}…`],
      [`…${'by the old shed in the yard [secret removed]'.slice(-shown)} ${gap} radishes`],
    ]);
  },
);

test('it shows the text around the match and a score', async () => {
  const ctx = await setupTest();
  const found = await ctx.asAssistant('notebook.find', { query: 'glass' });

  const notes = found.notes.map((note) => ({
    title: note.title,
    match: note.match,
    score: note.score,
  }));

  expect({ notes, next: found.next, searchedBy: found.searchedBy }).toStrictEqual({
    notes: [{ title: 'Beds', match: 'Sow beans under glass.', score: expect.any(Number) }],
    next: null,
    searchedBy: 'words',
  });
});

test.each([
  ['meaning', 'legumes', ['beans'], 'meaning'],
  ['both', 'legumes vent', ['jobs', 'beans'], 'both'],
  ['words', 'legumes', [], 'words'],
] as const)('it searches by %s', async (by, query, which, searchedBy) => {
  const ctx = await setupTest({ meanings: { beans: 1, legumes: 1 } });

  await ctx.indexAll();

  const found = await ctx.asAssistant('notebook.find', { query, by });

  expect({
    ids: found.notes.map((note) => note.noteID).toSorted(),
    searchedBy: found.searchedBy,
  }).toStrictEqual({ ids: which.map((name) => ctx[name]).toSorted(), searchedBy });
});

test('it searches by the words when meaning is not ready, and says so', async () => {
  const ctx = await setupTest();
  const found = await ctx.asAssistant('notebook.find', { query: 'glass', by: 'meaning' });

  expect([found.notes.length, found.searchedBy]).toStrictEqual([1, 'words']);
});

test.each([{ by: 'meaning' }, { by: 'both' }, {}] as const)(
  'it reports a word search for the excluded owner name alone with search options %j',
  async (options) => {
    const ctx = await startNotebookTestHost({ meanings: { robin: 1, beans: 2 } });

    await ctx.asAssistant('notebook.write', { title: 'Beds', body: 'Robin sowed beans.' });
    await ctx.indexAll();

    const found = await ctx.asOwner('notebook.find', { query: 'Robin', ...options });

    expect(found).toStrictEqual({
      notes: [],
      next: null,
      searchedBy: 'words',
      isMeaningPartial: false,
    });
  },
);

test.each([
  ['Robin', 'words', false],
  ['herbs', 'both', true],
] as const)(
  'it reports the meaning search coverage for %s while a visible note awaits indexing',
  async (query, searchedBy, isMeaningPartial) => {
    const ctx = await startNotebookTestHost({ meanings: { beans: 1, mint: 2, herbs: 2 } });

    await ctx.asAssistant('notebook.write', { title: 'Beds', body: 'Robin sowed beans.' });
    await ctx.indexAll();
    await ctx.asAssistant('notebook.write', { title: 'Pots', body: 'Robin planted mint.' });

    const found = await ctx.asOwner('notebook.find', { query });

    expect(found).toStrictEqual({ notes: [], next: null, searchedBy, isMeaningPartial });
  },
);

test('it reports partial meaning coverage when encoding a visible note failed', async () => {
  const ctx = await startNotebookTestHost({
    meanings: { mint: 2, herbs: 2 },
    failingWord: 'mint',
  });

  await ctx.asAssistant('notebook.write', { title: 'Pots', body: 'Robin planted mint.' });
  await ctx.indexAll();

  const found = await ctx.asOwner('notebook.find', { query: 'herbs' });

  expect({ found, failures: ctx.failures }).toMatchObject({
    found: { notes: [], next: null, searchedBy: 'both', isMeaningPartial: true },
    failures: [{ kind: 'document-encode' }],
  });
});

test('it keeps the notes with every tag, in any case, and retired ones only with all', async () => {
  const ctx = await setupTest();

  const query = 'beans vent';

  await ctx.asAssistant('notebook.retire', { noteID: ctx.jobs });

  interface FindFilter {
    tags?: string[];
    include?: 'all';
  }

  const readIDs = async (input: FindFilter) => {
    const found = await ctx.asAssistant('notebook.find', { query, ...input });

    return found.notes.map((note) => note.noteID).toSorted();
  };

  expect({
    tagged: await readIDs({ tags: ['GARDEN', 'Spring'] }),
    current: await readIDs({ tags: ['garden'] }),
    all: await readIDs({ tags: ['garden'], include: 'all' }),
  }).toStrictEqual({
    tagged: [ctx.beans],
    current: [ctx.beans],
    all: [ctx.beans, ctx.jobs].toSorted(),
  });
});

test('it gives 20 a page and the rest on the next', async () => {
  const ctx = await startNotebookTestHost();

  for (let count = 0; count < 23; count += 1) {
    await ctx.asAssistant('notebook.write', { title: `Bed ${String(count)}`, body: 'beans' });
  }

  const first = await ctx.asAssistant('notebook.find', { query: 'beans' });
  const second = await ctx.asAssistant('notebook.find', { query: 'beans', after: first.next ?? 0 });

  const ids = [...first.notes, ...second.notes].map((note) => note.noteID);

  expect([first.notes.length, first.next, second.next, new Set(ids).size]).toStrictEqual([
    20,
    20,
    null,
    23,
  ]);
});

test('it shows each note once over the pages of a search by words and meaning', async () => {
  const ctx = await startNotebookTestHost({ meanings: { beans: 1, lamp: 2 } });

  // The words put the first kind of note on top, and the meaning puts the second kind there.
  for (let count = 0; count < 45; count += 1) {
    await ctx.asAssistant('notebook.write', {
      title: `Bed ${String(count)}`,
      body: count % 3 === 0 ? 'sow beans early under the lamp' : 'beans',
    });
  }

  // A round encodes 16 notes, so one call leaves some out.
  await ctx.indexAll();
  await ctx.indexAll();

  const search = { query: 'sow beans early', by: 'both' } as const;

  const first = await ctx.asAssistant('notebook.find', search);
  const second = await ctx.asAssistant('notebook.find', { ...search, after: 20 });
  const third = await ctx.asAssistant('notebook.find', { ...search, after: 40 });

  const ids = [first, second, third].flatMap((page) => page.notes.map((note) => note.noteID));

  expect({ shown: ids.length, unique: new Set(ids).size }).toStrictEqual({ shown: 45, unique: 45 });
});

test('it finds again after a restart', async () => {
  const ctx = await setupTest();

  await ctx.restart();

  const found = await ctx.asAssistant('notebook.find', { query: 'glass' });

  expect(found.notes.map((note) => note.title)).toStrictEqual(['Beds']);
});
