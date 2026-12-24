import { expect, test } from 'bun:test';
import { linkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createTempDir } from '@zgeoff/testing/fs';
import { readFileIdentity } from './read-file-identity.ts';

test('it names a file the same through a hard link', async () => {
  const folder = createTempDir('file-identity').path;

  writeFileSync(join(folder, 'root.key'), 'sample');
  linkSync(join(folder, 'root.key'), join(folder, 'linked.key'));

  const named = await readFileIdentity(join(folder, 'root.key'));
  const linked = await readFileIdentity(join(folder, 'linked.key'));

  expect(linked).toStrictEqual(named);
});

test.each([
  ['nothing', 'absent.key'],
  ['a folder', '.'],
  ['a path through a file', 'root.key/inner'],
])('it reads no identity at %s', async (_case, name) => {
  const folder = createTempDir('file-identity').path;

  writeFileSync(join(folder, 'root.key'), 'sample');

  const identity = await readFileIdentity(join(folder, name));

  expect(identity).toBeNull();
});
