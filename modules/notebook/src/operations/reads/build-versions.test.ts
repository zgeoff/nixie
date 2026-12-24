import { expect, test } from 'bun:test';
import { startNotebookTestHost } from '../../test-utils/start-notebook-test-host.ts';

async function setupTest(edits: number) {
  const ctx = await startNotebookTestHost();
  const written = await ctx.asAssistant('notebook.write', { title: 'Beds', body: 'x' });

  const noteID = written.noteID;

  for (let count = 0; count < edits; count += 1) {
    await ctx.asAssistant('notebook.edit', { noteID, append: 'x' });
  }

  return { ...ctx, noteID };
}

test('it lists the versions newest first, 50 a page, with the writer, the model and the length', async () => {
  const ctx = await setupTest(51);

  const noteID = ctx.noteID;

  const first = await ctx.asOwner('notebook.versions', { noteID });

  const next = first.kind === 'versions' ? first.next : null;

  const second = await ctx.asOwner('notebook.versions', { noteID, after: next ?? 1 });

  const newest = first.kind === 'versions' ? { next: first.next, versions: first.versions } : null;

  const oldest =
    second.kind === 'versions'
      ? {
          next: second.next,
          versions: second.versions.map((listed) => ({ version: listed.version })),
        }
      : null;

  expect({ first: newest, second: oldest }).toStrictEqual({
    first: {
      next: 3,
      versions: Array.from({ length: 50 }, (_, index) => ({
        version: 52 - index,
        atMs: ctx.clock.now(),
        actorID: 'assistant',
        writer: 'the threads.thread',
        model: 'garden-model',
        characters: 52 - index,
      })),
    },
    second: { next: null, versions: [{ version: 2 }, { version: 1 }] },
  });
});

test('it reads the store no more often for a long history', async () => {
  const short = await setupTest(0);
  const long = await setupTest(9);

  const countReads = async (ctx: typeof short) => {
    const recorded = ctx.recordStatements();

    await ctx.asOwner('notebook.versions', { noteID: ctx.noteID });

    return recorded.length;
  };

  const longReads = await countReads(long);
  const shortReads = await countReads(short);

  expect(longReads).toBe(shortReads);
});
