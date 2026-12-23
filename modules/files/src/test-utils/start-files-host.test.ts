import { expect, test } from 'bun:test';
import { startFilesHost } from './start-files-host.ts';

test('it saves a file for each of its two features, and one can read only its own', async () => {
  const host = await startFilesHost();
  const file = await host.writeFile(null, { name: 'seeds.csv' }, { by: 'attic' });

  const reads = [await host.readOwn('attic', file), await host.readOwn('shed', file)];

  expect(reads.map((read) => read.kind)).toStrictEqual(['read', 'missing']);
});
