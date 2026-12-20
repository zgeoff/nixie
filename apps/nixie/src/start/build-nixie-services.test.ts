import { expect, test } from 'bun:test';
import { join } from 'node:path';

function setupTest() {
  const sourceFolder = join(import.meta.dir, '..');

  return {
    // Each file outside the tests that imports the timers package.
    readTimerImporters: async () => {
      const importers: string[] = [];

      for await (const path of new Bun.Glob('**/*.ts').scan({ cwd: sourceFolder })) {
        const isTest = path.endsWith('.test.ts') || path.split('/').includes('test-utils');

        const text = await Bun.file(join(sourceFolder, path)).text();

        if (!isTest && text.includes("from '@heynixie/timers'")) {
          importers.push(path);
        }
      }

      return importers;
    },
  };
}

test('it keeps the timers package out of every app file but the one that turns the service on', async () => {
  const ctx = setupTest();

  const importers = await ctx.readTimerImporters();

  expect(importers).toStrictEqual(['start/build-nixie-services.ts']);
});
