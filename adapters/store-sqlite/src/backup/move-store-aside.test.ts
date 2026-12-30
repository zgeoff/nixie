import { expect, test } from 'bun:test';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createTempDir } from '@zgeoff/testing/fs';
import { moveStoreAside } from './move-store-aside.ts';

test('it keeps the log beside the store that it moves', () => {
  const folder = createTempDir('store-aside').path;
  const store = join(folder, 'nixie.db');

  writeFileSync(store, 'a store');
  writeFileSync(`${store}-wal`, 'its last writes');

  const aside = moveStoreAside(store, 5000);

  expect({
    aside,
    names: readdirSync(folder).toSorted(),
    log: readFileSync(`${aside}-wal`, 'utf8'),
  }).toStrictEqual({
    aside: `${store}.damaged-5000`,
    names: ['nixie.db.damaged-5000', 'nixie.db.damaged-5000-wal'],
    log: 'its last writes',
  });
});
