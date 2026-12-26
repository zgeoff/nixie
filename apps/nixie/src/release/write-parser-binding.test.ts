import { expect, test } from 'bun:test';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { createTempDir } from '@zgeoff/testing/fs';
import { writeParserBinding } from './write-parser-binding.ts';

test('it puts the native addon where a bundle in the folder finds it', async () => {
  const folder = createTempDir('nixie-parser').path;

  await writeParserBinding(folder);

  const files = await readdir(join(folder, 'node_modules/@oxc-parser/binding-linux-x64-gnu'));

  expect(files).toIncludeAllMembers(['package.json', 'parser.linux-x64-gnu.node']);
});
