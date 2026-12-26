import { expect, onTestFinished, test } from 'bun:test';
import { createV1TestSource } from '@heynixie/v1-import/test-utils';
import { readV1NotebookSource } from './read-v1-notebook-source';

function setupTest() {
  const created = createV1TestSource({ records: [], extraSQL: [] });

  onTestFinished(() => {
    created.close();
  });

  return { source: created.source };
}

test('it reads a source with no notebook tables as an empty notebook', () => {
  const ctx = setupTest();
  const read = readV1NotebookSource(ctx.source);

  expect(read).toStrictEqual({ notes: [], versions: [], links: [], records: [], headSequence: 0 });
});
