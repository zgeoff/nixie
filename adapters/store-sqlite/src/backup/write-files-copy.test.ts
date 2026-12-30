import { expect, test } from 'bun:test';
import { linkSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createTempDir } from '@zgeoff/testing/fs';
import invariant from 'tiny-invariant';
import { readFileIdentity } from './read-file-identity.ts';
import { writeFilesCopy } from './write-files-copy.ts';

test("it leaves out a hard link to the root key after the key's own path is gone", async () => {
  const folder = createTempDir('files-copy').path;
  const files = join(folder, 'files');
  const key = join(folder, 'root.key');

  mkdirSync(files);
  writeFileSync(key, 'sample key');
  linkSync(key, join(files, 'linked'));
  writeFileSync(join(files, 'photo'), 'sealed bytes');

  const rootKey = await readFileIdentity(key);

  invariant(rootKey !== null, 'the key file is there');
  rmSync(key);

  await writeFilesCopy(
    files,
    join(folder, 'copy'),
    [
      { name: 'linked', sealedBytes: 10 },
      { name: 'photo', sealedBytes: 12 },
    ],
    rootKey,
  );

  expect(readdirSync(join(folder, 'copy'))).toStrictEqual(['photo']);
});
