import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStubBin, readStubCalls } from '@zgeoff/testing/bin';
import { $ } from 'bun';

function setupTest() {
  const directory = mkdtempSync(join(tmpdir(), 'nixie-model-gateway-'));

  onTestFinished(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  const summaryPath = join(directory, 'summary');
  const binaryPath = join(directory, 'model-gateway-linux-x64');

  writeFileSync(summaryPath, '');
  writeFileSync(binaryPath, 'invented binary');

  return {
    digest: '1352774f1a9f8522babf237e03a2293c5c11383a82a2b750bd06ee916a1f813e',
    binaryPath,
    binPath: join(directory, 'bin'),
    summaryPath,
    scriptPath: join(import.meta.dir, 'publish-model-gateway.ts'),
    run: (expectedDigest: string) =>
      $`${process.execPath} ${join(import.meta.dir, 'publish-model-gateway.ts')}`
        .env({
          PATH: join(directory, 'bin'),
          TAG: 'v0.59.0',
          BINARY: binaryPath,
          EXPECTED_SHA256: expectedDigest,
          GITHUB_STEP_SUMMARY: summaryPath,
        })
        .nothrow()
        .quiet(),
  };
}

test('it uploads the built binary that the release lacks, and writes its sha256', async () => {
  const ctx = setupTest();

  createStubBin(ctx.binPath, 'gh');

  const result = await ctx.run(ctx.digest);

  expect(result.exitCode).toBe(0);

  expect(readStubCalls(ctx.binPath)).toMatchObject([
    {
      name: 'gh',
      argv: ['release', 'view', 'v0.59.0', '--json', 'assets', '--jq', '.assets[].name'],
    },
    { name: 'gh', argv: ['release', 'upload', 'v0.59.0', ctx.binaryPath] },
  ]);

  expect(readFileSync(ctx.summaryPath, 'utf8')).toBe(
    `model-gateway-linux-x64 sha256: ${ctx.digest}\n`,
  );
});

test('it uploads nothing when the binary is not the one its build job hashed', async () => {
  const ctx = setupTest();

  createStubBin(ctx.binPath, 'gh');

  const result = await ctx.run('f'.repeat(64));

  expect(result.exitCode).toBe(1);
  expect(readStubCalls(ctx.binPath)).toStrictEqual([]);
});

test('it uploads nothing when the release already holds the binary', async () => {
  const ctx = setupTest();

  createStubBin(ctx.binPath, 'gh', {
    answers: [{ args: ['release', 'view'], stdout: 'model-gateway-linux-x64\n' }],
  });

  const result = await ctx.run(ctx.digest);

  expect(result.exitCode).toBe(0);
  expect(readStubCalls(ctx.binPath).map((call) => call.argv[1])).toStrictEqual(['view']);
});
