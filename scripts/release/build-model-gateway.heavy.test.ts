import { expect, onTestFinished, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStubBin, readStubCalls } from '@zgeoff/testing/bin';
import { $ } from 'bun';

function setupTest() {
  const directory = mkdtempSync(join(tmpdir(), 'nixie-build-model-gateway-'));

  onTestFinished(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  const outputPath = join(directory, 'output');

  writeFileSync(outputPath, '');
  writeFileSync(join(directory, 'summary'), '');
  mkdirSync(join(directory, 'dist', 'model-gateway'), { recursive: true });

  // the binary that the stubbed build would write
  writeFileSync(
    join(directory, 'dist', 'model-gateway', 'model-gateway-linux-x64'),
    'invented binary',
  );

  return {
    repoPath: directory,
    binPath: join(directory, 'bin'),
    outputPath,
    summaryPath: join(directory, 'summary'),
    scriptPath: join(import.meta.dir, 'build-model-gateway.ts'),
  };
}

test('it compiles the gateway and gives the sha256 of the binary as a step output', async () => {
  const ctx = setupTest();

  createStubBin(ctx.binPath, 'bun');

  const result = await $`${process.execPath} ${ctx.scriptPath}`
    .cwd(ctx.repoPath)
    .env({
      PATH: ctx.binPath,
      GITHUB_OUTPUT: ctx.outputPath,
      GITHUB_STEP_SUMMARY: ctx.summaryPath,
    })
    .nothrow()
    .quiet();

  expect(result.exitCode).toBe(0);

  expect(readStubCalls(ctx.binPath)).toMatchObject([
    {
      name: 'bun',
      argv: [
        'build',
        '--compile',
        '--target=bun-linux-x64',
        '--define',
        'NIXIE_TEST_BUILD=false',
        'apps/model-gateway/src/main.ts',
        '--outfile',
        'dist/model-gateway/model-gateway-linux-x64',
      ],
    },
  ]);

  expect(readFileSync(ctx.outputPath, 'utf8')).toBe(
    'sha256=1352774f1a9f8522babf237e03a2293c5c11383a82a2b750bd06ee916a1f813e\n',
  );
});
