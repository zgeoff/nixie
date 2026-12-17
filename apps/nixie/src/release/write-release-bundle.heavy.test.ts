import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { writeReleaseBundle } from './write-release-bundle.ts';

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-bundle-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const outdir = join(folder, 'out');
  const rootKeyPath = join(folder, 'root.key');

  writeFileSync(rootKeyPath, crypto.getRandomValues(new Uint8Array(32)));

  const runBundle = (argv: readonly string[], env: Record<string, string>) => {
    const result = Bun.spawnSync([process.execPath, join(outdir, 'main.js'), ...argv], {
      env,
      cwd: folder,
    });

    return { exitCode: result.exitCode, stdout: result.stdout.toString() };
  };

  return {
    outdir,
    runBundle,
    env: { NIXIE_DATA_PATH: join(folder, 'nixie.db'), NIXIE_ROOT_KEY_PATH: rootKeyPath },
  };
}

test('it bundles the nixie command and the model guest, with no test-only source', async () => {
  const ctx = setupTest();

  const bundle = await writeReleaseBundle(ctx.outdir);

  expect(bundle).toStrictEqual({
    files: ['main.js', 'model-guest.js'],
    forbiddenInputs: [],
  });
});

test('it installs a store from the bundle outside the workspace', async () => {
  const ctx = setupTest();

  await writeReleaseBundle(ctx.outdir);

  expect(ctx.runBundle(['install'], ctx.env)).toStrictEqual({
    exitCode: 0,
    stdout: expect.stringMatching(/^installed [0-9a-f-]{36}\n$/u),
  });
});
