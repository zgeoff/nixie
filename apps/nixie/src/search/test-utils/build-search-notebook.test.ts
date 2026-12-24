import { expect, test } from 'bun:test';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { buildNixieSearch } from '../../start/build-nixie-search.ts';
import { buildSearchNotebook } from './build-search-notebook.ts';

function setupTest() {
  const notebook = buildSearchNotebook('notes');

  return startTestHost({
    features: [notebook.feature],
    services: [buildNixieSearch(null, null, () => {})],
  });
}

test('it writes a note and returns its id', async () => {
  const ctx = await setupTest();
  const written = await ctx.capability().actByName('notes.write', { text: 'boiler' });

  expect(written).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: { noteID: expect.any(String) },
    sources: [{ type: 'notes.note', id: expect.any(String) }],
    changed: 'boiler',
  });
});

test('it fails a write told to fail', async () => {
  const ctx = await setupTest();
  const written = await ctx.capability().actByName('notes.write', { text: 'boiler', fails: true });

  expect(written).toMatchObject({ kind: 'failed' });
});
