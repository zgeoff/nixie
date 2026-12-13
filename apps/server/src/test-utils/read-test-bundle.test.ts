import { expect, test } from 'bun:test';
import { readTestBundle } from './read-test-bundle';

test('it reads the server, device preview and SQLite worker from the release bundle of the run', async () => {
  const bundle = await readTestBundle(false);

  expect(bundle.files).toStrictEqual(['main.js', 'screen.css', 'screen.js', 'sqlite-worker.js']);
  expect(bundle.mainText).toInclude('sqlite-worker');
});
