import { expect, test } from 'bun:test';
import { join } from 'node:path';

test('it starts on the public network, and only the test build hands the command another', async () => {
  const appFolder = join(import.meta.dir, '..');

  const paths = await Array.fromAsync(new Bun.Glob('src/**/*.ts').scan({ cwd: appFolder }));

  const read = await Promise.all(
    paths
      .filter((path) => !path.endsWith('.test.ts'))
      .map(async (path) => ({ path, text: await Bun.file(join(appFolder, path)).text() })),
  );

  const callers = read
    .filter((source) => /(?<!function )runNixieCommand\(/u.test(source.text))
    .map((source) => ({ path: source.path, givesNetwork: source.text.includes('openNetwork:') }))
    .toSorted((one, other) => one.path.localeCompare(other.path));

  expect(callers).toStrictEqual([
    { path: 'src/main.ts', givesNetwork: false },
    { path: 'src/test-utils/recover/run-fault-nixie.ts', givesNetwork: true },
    { path: 'src/test-utils/start-served-journey.ts', givesNetwork: false },
  ]);
});
