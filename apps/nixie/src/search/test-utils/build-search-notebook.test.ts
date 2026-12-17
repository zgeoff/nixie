import { expect, onTestFinished, test } from 'bun:test';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { buildNixieSearch } from '../build-nixie-search.ts';
import { buildNotebookOwner } from './build-notebook-owner.ts';
import { buildSearchNotebook } from './build-search-notebook.ts';

async function setupTest() {
  const search = buildNixieSearch({
    owners: [buildNotebookOwner('notes')],
    encoder: null,
    report: () => {},
  });

  onTestFinished(() => search.close());

  const testHost = await startTestHost({
    features: [buildSearchNotebook('notes', search.for('notes'))],
  });

  return testHost;
}

test('it writes a note and returns its id', async () => {
  const ctx = await setupTest();
  const written = await ctx.capability().actUnchecked('notes.write', { text: 'boiler' });

  expect(written).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: { noteID: expect.any(String) },
    sources: [{ type: 'notes.note', id: expect.any(String) }],
  });
});

test('it fails a write told to fail', async () => {
  const ctx = await setupTest();

  const written = await ctx
    .capability()
    .actUnchecked('notes.write', { text: 'boiler', fails: true });

  expect(written).toMatchObject({ kind: 'failed' });
});
