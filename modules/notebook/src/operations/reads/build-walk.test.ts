import { expect, test } from 'bun:test';
import { startNotebookTestHost } from '../../test-utils/start-notebook-test-host.ts';

// beds cites the letter, which rows disputes, and rows is part of jobs, which links back to beds
async function setupTest() {
  const ctx = await startNotebookTestHost();
  const beds = await ctx.asAssistant('notebook.write', { title: 'A', body: 'BODYWORD' });
  const rows = await ctx.asAssistant('notebook.write', { title: 'B', body: 'x' });
  const jobs = await ctx.asAssistant('notebook.write', { title: 'C', body: 'x' });
  const letter = await ctx.writeLetter();

  await ctx.asAssistant('notebook.link', { fromNoteID: beds.noteID, to: letter, type: 'cites' });
  await ctx.asAssistant('notebook.link', { fromNoteID: rows.noteID, to: letter, type: 'disputes' });

  await ctx.asAssistant('notebook.link', {
    fromNoteID: rows.noteID,
    to: { type: 'notebook.note', id: jobs.noteID },
    type: 'part-of',
  });

  await ctx.asAssistant('notebook.link', {
    fromNoteID: jobs.noteID,
    to: { type: 'notebook.note', id: beds.noteID },
    type: 'cites',
  });

  return { ...ctx, beds: beds.noteID, rows: rows.noteID, jobs: jobs.noteID, letter };
}

test('it follows links both ways, visits each record once, and gives no text of a note', async () => {
  const ctx = await setupTest();

  await ctx.asAssistant('notebook.retire', { noteID: ctx.jobs });

  const walked = await ctx.asAssistant('notebook.walk', { noteID: ctx.beds, hops: 3 });

  expect({
    records: walked.records.map((record) => [record.subject.id, record.hops, record.title]),
    retired: walked.records.filter((record) => record.isRetired).map((record) => record.title),
    links: walked.links.length,
    isCut: walked.isCut,
    hasText: JSON.stringify(walked).includes('BODYWORD'),
  }).toStrictEqual({
    records: [
      [ctx.beds, 0, 'A'],
      [ctx.letter.id, 1, 'the letters.letter'],
      [ctx.jobs, 1, 'C'],
      [ctx.rows, 2, 'B'],
    ],
    retired: ['C'],
    links: 4,
    isCut: false,
    hasText: false,
  });
});

test('it lists what is forgotten apart, and goes no further from it', async () => {
  const ctx = await setupTest();

  await ctx.forgetLetter(ctx.letter);

  const walked = await ctx.asAssistant('notebook.walk', {
    noteID: ctx.beds,
    hops: 3,
    types: ['cites', 'disputes'],
  });

  expect({
    records: walked.records.map((record) => record.title),
    gone: walked.gone.map((subject) => subject.id),
  }).toStrictEqual({ records: ['A', 'C'], gone: [ctx.letter.id] });
});

test('it stops at 200 records and says so', async () => {
  const ctx = await setupTest();

  for (let count = 0; count < 200; count += 1) {
    const to = await ctx.writeLetter();

    await ctx.asAssistant('notebook.link', { fromNoteID: ctx.beds, to, type: 'cites' });
  }

  const walked = await ctx.asAssistant('notebook.walk', { noteID: ctx.beds });

  expect([walked.records.length, walked.isCut]).toStrictEqual([200, true]);
});
