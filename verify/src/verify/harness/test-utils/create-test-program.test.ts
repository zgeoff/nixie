import { expect, test } from 'bun:test';
import { createTestProgram } from './create-test-program.ts';

test('it installs an empty store even when another program has restored a backup', async () => {
  const first = await createTestProgram();
  const runner = await first.createRunner();

  await runner.restore('/fetched', { setsStoreAside: true });

  const second = await createTestProgram();

  await second.createRunner();

  const stores = {
    first: await Bun.file(first.dataPath).text(),
    second: await Bun.file(second.dataPath).text(),
  };

  expect(stores).toStrictEqual({ first: 'a backup', second: 'empty' });
});
