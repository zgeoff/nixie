import { expect, test } from 'bun:test';
import { startNotebookTestHost } from '../test-utils/start-notebook-test-host.ts';

function setupTest() {
  return startNotebookTestHost({ startMs: Date.parse('2031-05-02T08:00:00.000Z') });
}

test('it keeps every version of an edited note, oldest first, each with its whole content', async () => {
  const ctx = await setupTest();

  const t0 = ctx.clock.now();

  const written = await ctx.asOwner('notebook.write', {
    title: 'Pond liner',
    body: 'Measure twice.',
    tags: ['pond'],
    isPrivate: false,
  });

  ctx.clock.advance(60_000);

  await ctx.asOwner('notebook.edit', { noteID: written.noteID, body: 'Four by three metres.' });

  ctx.clock.advance(60_000);

  await ctx.asAssistant('notebook.edit', { noteID: written.noteID, tags: ['pond', 'summer'] });

  const versions = await ctx.asOwner('notebook.versions', { noteID: written.noteID });

  expect(versions).toStrictEqual({
    kind: 'found',
    versions: [
      {
        version: 1,
        eventID: expect.any(String),
        atMs: t0,
        actorID: ctx.actors.owner.id,
        isPrivate: false,
        title: 'Pond liner',
        body: 'Measure twice.',
        tags: ['pond'],
      },
      {
        version: 2,
        eventID: expect.any(String),
        atMs: t0 + 60_000,
        actorID: ctx.actors.owner.id,
        isPrivate: false,
        title: 'Pond liner',
        body: 'Four by three metres.',
        tags: ['pond'],
      },
      {
        version: 3,
        eventID: expect.any(String),
        atMs: t0 + 120_000,
        actorID: ctx.actors.assistant.id,
        isPrivate: false,
        title: 'Pond liner',
        body: 'Four by three metres.',
        tags: ['pond', 'summer'],
      },
    ],
  });
});

test('it shows the owner only the number, time and author of versions written while a now-public note was private', async () => {
  const ctx = await setupTest();

  const t0 = ctx.clock.now();

  const written = await ctx.asAssistant('notebook.write', {
    title: 'Gift list',
    body: 'Telescope.',
    tags: ['gifts'],
    isPrivate: true,
  });

  ctx.clock.advance(60_000);

  await ctx.asAssistant('notebook.edit', {
    noteID: written.noteID,
    title: 'Reading list',
    body: 'Two novels.',
    tags: ['books'],
    isPrivate: false,
  });

  const versions = await ctx.asOwner('notebook.versions', { noteID: written.noteID });

  expect(versions).toStrictEqual({
    kind: 'found',
    versions: [
      { version: 1, atMs: t0, actorID: ctx.actors.assistant.id },
      {
        version: 2,
        eventID: expect.any(String),
        atMs: t0 + 60_000,
        actorID: ctx.actors.assistant.id,
        isPrivate: false,
        title: 'Reading list',
        body: 'Two novels.',
        tags: ['books'],
      },
    ],
  });
});

test('it shows the assistant the content of versions written while a now-public note was private', async () => {
  const ctx = await setupTest();

  const t0 = ctx.clock.now();

  const written = await ctx.asAssistant('notebook.write', {
    title: 'Gift list',
    body: 'Telescope.',
    tags: ['gifts'],
    isPrivate: true,
  });

  await ctx.asAssistant('notebook.edit', {
    noteID: written.noteID,
    title: 'Reading list',
    body: 'Two novels.',
    tags: ['books'],
    isPrivate: false,
  });

  const versions = await ctx.asAssistant('notebook.versions', { noteID: written.noteID });

  expect(versions).toStrictEqual({
    kind: 'found',
    versions: [
      {
        version: 1,
        eventID: expect.any(String),
        atMs: t0,
        actorID: ctx.actors.assistant.id,
        isPrivate: true,
        title: 'Gift list',
        body: 'Telescope.',
        tags: ['gifts'],
      },
      {
        version: 2,
        eventID: expect.any(String),
        atMs: t0,
        actorID: ctx.actors.assistant.id,
        isPrivate: false,
        title: 'Reading list',
        body: 'Two novels.',
        tags: ['books'],
      },
    ],
  });
});

test('it hides every version of a note from the owner once an edit makes it private', async () => {
  const ctx = await setupTest();

  const written = await ctx.asAssistant('notebook.write', {
    title: 'Ladder',
    body: 'Borrowed from next door.',
    tags: [],
    isPrivate: false,
  });

  await ctx.asAssistant('notebook.edit', { noteID: written.noteID, isPrivate: true });

  const versions = await ctx.asOwner('notebook.versions', { noteID: written.noteID });

  expect(versions).toStrictEqual({ kind: 'not-found' });
});
