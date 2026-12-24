import { expect, test } from 'bun:test';
import { statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createTempDir } from '@zgeoff/testing/fs';
import { createFilesFolder } from './create-files-folder.ts';

test('it makes a folder that only its owner can open, with each missing folder above it', async () => {
  const filesDir = join(createTempDir('files-folder').path, 'kept', 'files');

  const issue = await createFilesFolder(filesDir);

  expect({ issue, mode: statSync(filesDir).mode & 0o777 }).toStrictEqual({
    issue: null,
    mode: 0o700,
  });
});

test('it says that it cannot make a folder where a file is', async () => {
  const filesDir = join(createTempDir('files-folder').path, 'files');

  writeFileSync(filesDir, '');

  const issue = await createFilesFolder(filesDir);

  expect(issue).toStrictEqual({
    reason: 'no-files-folder',
    detail: `nixie can't make the folder ${filesDir} that NIXIE_FILES_DIR names; set it to a folder that nixie can write`,
  });
});
