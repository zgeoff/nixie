import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

async function setupTest() {
  const directory = await mkdtemp(join(tmpdir(), 'nixie-release-'));

  onTestFinished(() => rm(directory, { recursive: true, force: true }));

  // Each environment starts cold. A shared template would hide a development JSX transform
  // selected by a test worker before the release build ran.
  const writeBundle = (mode: string) => {
    const outdir = join(directory, mode, 'out');

    const build = Bun.spawnSync(
      [process.execPath, join(import.meta.dir, '../src/run-release-build.ts'), outdir],
      { env: { ...process.env, NODE_ENV: mode, XDG_CACHE_HOME: join(directory, mode, 'cache') } },
    );

    return { build, outdir };
  };

  return { writeBundle };
}

test('it builds the same production preview when a test worker packages the server', async () => {
  const ctx = await setupTest();

  const release = ctx.writeBundle('production');
  const worker = ctx.writeBundle('test');

  expect(release.build.exitCode).toBe(0);
  expect(worker.build.exitCode).toBe(0);

  expect(release.build.stdout.toString()).toBe(
    'the release bundle holds main.js, screen.css, screen.js, sqlite-worker.js, with no test-build ID\n',
  );

  const production = await Bun.file(join(release.outdir, 'screen.js')).bytes();
  const tested = await Bun.file(join(worker.outdir, 'screen.js')).bytes();

  expect(Buffer.from(tested).equals(production)).toBeTrue();
});
