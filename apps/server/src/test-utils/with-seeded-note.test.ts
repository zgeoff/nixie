import { expect, test } from 'bun:test';
import { createTestClient } from './create-test-client';
import type { InProcessNixieOptions } from './start-in-process-nixie';
import { startInProcessNixie } from './start-in-process-nixie';
import { withSeededNote } from './with-seeded-note';

async function setupTest(options: Pick<InProcessNixieOptions, 'beforeStart'>) {
  const nixie = await startInProcessNixie(options);

  return createTestClient(nixie);
}

test('it leaves a note that the next server can read by the ID the seed received', async () => {
  const seeded = Promise.withResolvers<string>();

  const ctx = await setupTest({
    beforeStart: (files) =>
      withSeededNote(files, { title: 'Library', body: 'Return the atlas.' }, (_notebook, id) => {
        seeded.resolve(id);
      }),
  });

  const note = await seeded.promise;
  const read = await ctx.client.notebook.readNote({ note });

  expect(read).toStrictEqual({
    note,
    title: 'Library',
    body: 'Return the atlas.',
    version: 1,
    versionCount: 1,
    tags: [],
    isPrivate: false,
    isRetired: false,
    retiredAt: null,
    links: [],
    backlinks: [],
    history: [
      { at: expect.any(Date), chars: 17, model: 'model-a', version: 1, writer: 'conversation' },
    ],
    historyNext: null,
    ownerOpenedAt: null,
    readAt: null,
  });
});
