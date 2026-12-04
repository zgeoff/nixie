import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStubBin } from '@zgeoff/testing/bin';
import { $ } from 'bun';

function setupTest() {
  const directory = mkdtempSync(join(tmpdir(), 'nixie-upload-release-asset-'));

  onTestFinished(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  const filePath = join(directory, 'notes.json');

  writeFileSync(filePath, 'invented asset\n');

  const binPath = join(directory, 'bin');

  const run = async (assets: readonly unknown[]) => {
    const gh = createStubBin(binPath, 'gh', {
      answers: [
        {
          args: ['api', 'repos/invented/repo/releases/tags/v0.59.0'],
          stdout: JSON.stringify({ assets }),
        },
        { args: ['release', 'upload', 'v0.59.0', filePath] },
      ],
    });

    const result =
      await $`bash ${join(import.meta.dir, 'upload-release-asset.sh')} v0.59.0 ${filePath}`
        .env({
          PATH: `${binPath}:${process.env['PATH'] ?? ''}`,
          GH_REPO: 'invented/repo',
        })
        .nothrow()
        .quiet();

    return {
      exitCode: result.exitCode,
      stdout: result.stdout.toString(),
      uploads: gh.readCalls().filter((call) => call.argv[0] === 'release').length,
    };
  };

  return {
    fileDigest: 'sha256:8a3c302e8641f0382b708de611dd9ca738a7991e2f47be3760fc3e8b67d46bdb',
    run,
  };
}

test('it uploads a file that the release does not hold yet', async () => {
  const ctx = setupTest();

  const result = await ctx.run([{ name: 'other.json', digest: ctx.fileDigest }]);

  expect(result).toStrictEqual({ exitCode: 0, stdout: '', uploads: 1 });
});

test('it skips a file that the release holds with the same bytes', async () => {
  const ctx = setupTest();

  const result = await ctx.run([{ name: 'notes.json', digest: ctx.fileDigest }]);

  expect(result).toStrictEqual({
    exitCode: 0,
    stdout: 'v0.59.0 already holds notes.json with the same bytes\n',
    uploads: 0,
  });
});

test('it fails and deletes nothing when the release holds the name with other bytes', async () => {
  const ctx = setupTest();

  const result = await ctx.run([{ name: 'notes.json', digest: `sha256:${'0'.repeat(64)}` }]);

  expect(result).toStrictEqual({
    exitCode: 1,
    stdout: expect.stringContaining('::error::v0.59.0 already holds notes.json'),
    uploads: 0,
  });
});

test('it fails when the release holds the name with no digest', async () => {
  const ctx = setupTest();

  const result = await ctx.run([{ name: 'notes.json', digest: null }]);

  expect(result).toStrictEqual({
    exitCode: 1,
    stdout: expect.stringContaining('with the digest unknown'),
    uploads: 0,
  });
});
