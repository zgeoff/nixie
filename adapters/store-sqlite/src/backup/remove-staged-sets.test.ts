import { expect, test } from 'bun:test';
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createTempDir } from '@zgeoff/testing/fs';
import { removeStagedSets } from './remove-staged-sets.ts';

function setupTest() {
  const shared = createTempDir('nixie-sets').path;

  return {
    shared,
    writeSet: (name: string, files: readonly string[]) => {
      mkdirSync(join(shared, name));

      for (const file of files) {
        writeFileSync(join(shared, name, file), 'a file of the set');
      }
    },
  };
}

test('it removes whole and cut sets, and nothing else in the shared folder', async () => {
  const ctx = setupTest();

  ctx.writeSet('000000000041', ['manifest.json', 'nixie.db', 'keys.db', 'complete']);
  ctx.writeSet('000000000042', ['nixie.db']);
  ctx.writeSet('000000000043.partial', ['nixie.db', 'keys.db']);
  ctx.writeSet('restore-check', ['request.json']);

  writeFileSync(join(ctx.shared, 'floor.json'), '{"format":1,"set":41}');

  await removeStagedSets(ctx.shared);

  expect(readdirSync(ctx.shared).toSorted()).toStrictEqual(['floor.json', 'restore-check']);
});
