import { expect, test } from 'bun:test';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { createTempDir } from '@zgeoff/testing/fs';
import { writeQuickRepository } from './write-quick-repository.ts';

test('it writes a config, and one key that is named by its own checksum', () => {
  const folder = join(createTempDir('quick-repository').path, 'data-repository');

  writeQuickRepository(folder, 'data-word');

  const names = readdirSync(folder);
  const keyIDs = readdirSync(join(folder, 'keys'));
  const key = readFileSync(join(folder, 'keys', keyIDs[0] ?? ''));

  expect({ names, keyIDs }).toStrictEqual({
    names: expect.toIncludeSameMembers(['config', 'keys']),
    keyIDs: [new Bun.CryptoHasher('sha256').update(key).digest('hex')],
  });
});
