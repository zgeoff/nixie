import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStubBin } from '@zgeoff/testing/bin';
import { $ } from 'bun';

function setupTest() {
  const directory = mkdtempSync(join(tmpdir(), 'nixie-sdk-change-'));

  onTestFinished(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  const outputPath = join(directory, 'output');
  const summaryPath = join(directory, 'summary');

  writeFileSync(outputPath, '');
  writeFileSync(summaryPath, '');

  return {
    binPath: join(directory, 'bin'),
    outputPath,
    summaryPath,
    scriptPath: join(import.meta.dir, 'read-sdk-change.ts'),
  };
}

test('it outputs changed=true when the diff bumps the SDK', async () => {
  const ctx = setupTest();

  createStubBin(ctx.binPath, 'git', {
    answers: [
      {
        args: [
          'diff',
          '--unified=0',
          '--no-renames',
          'HEAD^1',
          'HEAD',
          '--',
          'package.json',
          'bun.lock',
        ],
        stdout: [
          '--- a/package.json',
          '+++ b/package.json',
          '-      "@anthropic-ai/claude-agent-sdk": "0.3.330",',
          '+      "@anthropic-ai/claude-agent-sdk": "0.3.331",',
          '',
        ].join('\n'),
      },
    ],
  });

  const result = await $`${process.execPath} ${ctx.scriptPath}`
    .env({
      PATH: ctx.binPath,
      GITHUB_OUTPUT: ctx.outputPath,
      GITHUB_STEP_SUMMARY: ctx.summaryPath,
    })
    .nothrow()
    .quiet();

  expect(result.exitCode).toBe(0);
  expect(readFileSync(ctx.outputPath, 'utf8')).toBe('changed=true\n');
});

test('it outputs changed=false when the diff is empty', async () => {
  const ctx = setupTest();

  createStubBin(ctx.binPath, 'git', {
    answers: [
      {
        args: [
          'diff',
          '--unified=0',
          '--no-renames',
          'HEAD^1',
          'HEAD',
          '--',
          'package.json',
          'bun.lock',
        ],
        stdout: '',
      },
    ],
  });

  const result = await $`${process.execPath} ${ctx.scriptPath}`
    .env({
      PATH: ctx.binPath,
      GITHUB_OUTPUT: ctx.outputPath,
      GITHUB_STEP_SUMMARY: ctx.summaryPath,
    })
    .nothrow()
    .quiet();

  expect(result.exitCode).toBe(0);
  expect(readFileSync(ctx.outputPath, 'utf8')).toBe('changed=false\n');
});
