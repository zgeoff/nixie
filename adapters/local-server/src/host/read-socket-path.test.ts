import { expect, test } from 'bun:test';
import { symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { createTempDir } from '@zgeoff/testing/fs';
import { readSocketPath } from './read-socket-path.ts';

test('it leads a link to a store to the socket beside the store itself', async () => {
  const folder = createTempDir('socket-path').path;
  const storePath = join(folder, 'garden.db');
  const linkPath = join(folder, 'link.db');

  await Bun.write(storePath, '');

  symlinkSync(storePath, linkPath);

  expect(readSocketPath(linkPath)).toBe(`${storePath}.host.sock`);
});

test('it names the socket beside the path when no store is there yet', () => {
  const dataPath = join(createTempDir('socket-path').path, 'orchard.db');

  expect(readSocketPath(dataPath)).toBe(`${dataPath}.host.sock`);
});
