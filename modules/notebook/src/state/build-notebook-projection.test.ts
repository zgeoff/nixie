import { expect, test } from 'bun:test';
import { startNotebookTestHost } from '../test-utils/start-notebook-test-host.ts';

function setupTest() {
  return startNotebookTestHost({ startMs: Date.parse('2031-05-02T08:00:00.000Z') });
}

test('it rebuilds the same notes, versions and links from the log', async () => {
  const ctx = await setupTest();

  const kept = await ctx.asAssistant('notebook.write', {
    title: 'Boiler service',
    body: 'Due in October.',
    tags: ['house'],
    isPrivate: false,
  });

  const other = await ctx.asAssistant('notebook.write', {
    title: 'Old quote',
    body: 'From the first plumber.',
    tags: [],
    isPrivate: true,
  });

  ctx.clock.advance(1000);

  await ctx.asAssistant('notebook.edit', { noteID: kept.noteID, isPrivate: true });

  await ctx.asAssistant('notebook.link', {
    fromNoteID: kept.noteID,
    to: { kind: 'event', eventID: 'b5f3c1de-0000-4000-8000-000000000001' },
    type: 'cites',
  });

  await ctx.asAssistant('notebook.link', {
    fromNoteID: kept.noteID,
    to: { kind: 'note', noteID: other.noteID },
    type: 'supersedes',
  });

  await ctx.asAssistant('notebook.retire', { noteID: kept.noteID });

  const readAll = async () => ({
    list: await ctx.asAssistant('notebook.list', { include: 'all' }),
    kept: await ctx.asAssistant('notebook.read', { noteID: kept.noteID }),
    other: await ctx.asAssistant('notebook.read', { noteID: other.noteID }),
    keptVersions: await ctx.asAssistant('notebook.versions', { noteID: kept.noteID }),
    otherVersions: await ctx.asAssistant('notebook.versions', { noteID: other.noteID }),
  });

  const live = await readAll();

  await ctx.rebuild();

  const rebuilt = await readAll();

  expect(rebuilt).toStrictEqual(live);
});

test('it rebuilds the same notes, versions and links from the log, a forgotten note included', async () => {
  const ctx = await setupTest();

  const kept = await ctx.asAssistant('notebook.write', {
    title: 'Boiler service',
    body: 'Due in October.',
    tags: ['house'],
    isPrivate: false,
  });

  const gone = await ctx.asAssistant('notebook.write', {
    title: 'Old quote',
    body: 'From the first plumber.',
    tags: [],
    isPrivate: true,
  });

  ctx.clock.advance(1000);

  await ctx.asAssistant('notebook.edit', { noteID: kept.noteID, isPrivate: true });

  await ctx.asAssistant('notebook.link', {
    fromNoteID: kept.noteID,
    to: { kind: 'event', eventID: 'b5f3c1de-0000-4000-8000-000000000001' },
    type: 'cites',
  });

  await ctx.asAssistant('notebook.link', {
    fromNoteID: kept.noteID,
    to: { kind: 'note', noteID: gone.noteID },
    type: 'supersedes',
  });

  await ctx.asAssistant('notebook.retire', { noteID: kept.noteID });
  await ctx.asAssistant('notebook.forget', { noteID: gone.noteID, version: 1 });

  const readAll = async () => ({
    list: await ctx.asAssistant('notebook.list', { include: 'all' }),
    kept: await ctx.asAssistant('notebook.read', { noteID: kept.noteID }),
    gone: await ctx.asAssistant('notebook.read', { noteID: gone.noteID }),
    keptVersions: await ctx.asAssistant('notebook.versions', { noteID: kept.noteID }),
    goneVersions: await ctx.asAssistant('notebook.versions', { noteID: gone.noteID }),
  });

  const live = await readAll();

  await ctx.rebuild();

  const rebuilt = await readAll();

  expect(rebuilt).toStrictEqual(live);
});
