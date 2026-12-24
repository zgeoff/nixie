import { expect, test } from 'bun:test';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { createTempDir } from '@zgeoff/testing/fs';
import { writeQuickRepository } from './write-quick-repository.ts';

test.each([['data-word' as const], ['key-word' as const]])(
  'it writes a config, and one key that is named by its own checksum, for the password %s',
  (password) => {
    const folder = join(createTempDir('quick-repository').path, 'repository');

    writeQuickRepository(folder, password);

    const names = readdirSync(folder);
    const keyIDs = readdirSync(join(folder, 'keys'));
    const key = readFileSync(join(folder, 'keys', keyIDs[0] ?? ''));

    expect({ names, keyIDs }).toStrictEqual({
      names: expect.toIncludeSameMembers(['config', 'keys']),
      keyIDs: [new Bun.CryptoHasher('sha256').update(key).digest('hex')],
    });
  },
);
