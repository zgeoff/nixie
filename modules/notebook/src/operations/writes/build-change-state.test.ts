import { expect, test } from 'bun:test';
import { startNotebookTestHost } from '../../test-utils/start-notebook-test-host.ts';

test('it retires and restores a note once each, with no version', async () => {
  const ctx = await startNotebookTestHost();
  const written = await ctx.asAssistant('notebook.write', { title: 'Beds', body: 'Sow.' });

  const noteID = written.noteID;

  const kinds = [
    await ctx.asAssistant('notebook.restore', { noteID }),
    await ctx.asAssistant('notebook.retire', { noteID }),
    await ctx.asAssistant('notebook.retire', { noteID }),
  ].map((changed) => changed.kind);

  const retired = await ctx.asAssistant('notebook.read', { noteID });
  const listed = await ctx.asAssistant('notebook.list', {});
  const all = await ctx.asAssistant('notebook.list', { include: 'all' });

  await ctx.asAssistant('notebook.restore', { noteID });

  const restored = await ctx.asAssistant('notebook.list', {});

  const retiredRead =
    retired.kind === 'note'
      ? {
          version: retired.version,
          isRetired: retired.isRetired,
          retiredAtMs: retired.retiredAtMs,
        }
      : null;

  expect({
    kinds,
    retired: retiredRead,
    counts: [listed.notes.length, all.notes.length],
    after: restored.notes.length,
  }).toStrictEqual({
    kinds: ['unchanged', 'retired', 'unchanged'],
    retired: { version: 1, isRetired: true, retiredAtMs: ctx.clock.now() },
    counts: [0, 1],
    after: 1,
  });
});

test('it retires a due note by itself once, at the start of its day, and never again after a restore', async () => {
  const ctx = await startNotebookTestHost({ startMs: Date.parse('2031-06-30T13:59:00.000Z') });

  const written = await ctx.asAssistant('notebook.write', {
    title: 'Beds',
    body: 'Sow.',
    retireOn: '2031-07-01',
  });

  const noteID = written.noteID;

  const readIsRetired = async () => {
    const read = await ctx.asAssistant('notebook.read', { noteID });

    return read.kind === 'note' ? [read.isRetired, read.retireAtMs !== null] : null;
  };

  await ctx.retireDue();

  const before = await readIsRetired();

  ctx.clock.advance(60_000);

  await ctx.retireDue();

  const due = await readIsRetired();

  await ctx.asAssistant('notebook.restore', { noteID });
  await ctx.asAssistant('notebook.edit', { noteID, append: ' Weed.' });
  await ctx.retireDue();

  expect({ before, due, restored: await readIsRetired() }).toStrictEqual({
    before: [false, true],
    due: [true, false],
    restored: [false, false],
  });
});

test('it clears a date with null, and keeps the same rows after a rebuild', async () => {
  const ctx = await startNotebookTestHost();

  const retireAt = ctx.clock.now() + 1000;

  const kept = await ctx.asAssistant('notebook.write', { title: 'Beds', body: 'Sow.', retireAt });
  const past = await ctx.asAssistant('notebook.write', { title: 'Rows', body: 'Sow.', retireAt });

  await ctx.asAssistant('notebook.edit', { noteID: kept.noteID, version: 1, retireAt: null });

  ctx.clock.advance(1000);

  await ctx.retireDue();

  const live = await ctx.asAssistant('notebook.list', { include: 'all' });

  await ctx.rebuild();

  const rebuilt = await ctx.asAssistant('notebook.list', { include: 'all' });

  expect({
    retired: live.notes.map((note) => [note.noteID, note.isRetired]),
    rebuilt,
  }).toStrictEqual({
    retired: expect.arrayContaining([
      [kept.noteID, false],
      [past.noteID, true],
    ]),
    rebuilt: live,
  });
});
