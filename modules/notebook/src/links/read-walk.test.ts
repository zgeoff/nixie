import { expect, test } from 'bun:test';
import { startNotebookTestHost } from '../test-utils/start-notebook-test-host.ts';

test.each([
  ['stops at the most records it may give and says so', 3, 3, true],
  ['gives every record when they fit exactly', 4, 4, false],
] as const)('it %s', async (_what, maxRecords, count, isCut) => {
  const ctx = await startNotebookTestHost();
  const beds = await ctx.asAssistant('notebook.write', { title: 'Beds', body: 'x' });

  const letters = [await ctx.writeLetter(), await ctx.writeLetter(), await ctx.writeLetter()];

  for (const to of letters) {
    await ctx.asAssistant('notebook.link', { fromNoteID: beds.noteID, to, type: 'cites' });
  }

  const walked = await ctx.walkLinks({
    startID: beds.noteID,
    hops: 1,
    types: undefined,
    maxRecords,
    isHidden: () => false,
  });

  expect([walked.nodes.length, walked.links.length, walked.isCut]).toStrictEqual([
    count,
    count - 1,
    isCut,
  ]);
});
