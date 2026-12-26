import { expect, test } from 'bun:test';
import { readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createTempDir } from '@zgeoff/testing/fs';
import { writeWebClientBuild } from './write-web-client-build.ts';

test("it writes one build into each caller's folder, and leaves no build folder behind", async () => {
  const folder = createTempDir('nixie-web-build').path;

  const [first, second] = await Promise.all([
    writeWebClientBuild(join(folder, 'first')),
    writeWebClientBuild(join(folder, 'second')),
  ]);

  const firstPage = await Bun.file(join(first, 'index.html')).text();
  const secondPage = await Bun.file(join(second, 'index.html')).text();
  const names = await readdir(tmpdir());

  expect(firstPage).toInclude('<html');
  expect(secondPage).toBe(firstPage);

  expect(
    names.filter((name) => name.startsWith(`web-client-build-${String(process.pid)}-`)),
  ).toStrictEqual([]);
});

test('it builds the client with React Compiler', async () => {
  const folder = createTempDir('nixie-web-build').path;

  const webDir = await writeWebClientBuild(folder);

  const scripts = await Promise.all(
    [...new Bun.Glob('assets/*.js').scanSync(webDir)].map((path) =>
      Bun.file(join(webDir, path)).text(),
    ),
  );

  // React holds the name once, and each file the compiler changed reads it again.
  const reads = scripts.join('').split('react.memo_cache_sentinel').length - 1;

  expect(reads).toBeGreaterThan(10);
});
