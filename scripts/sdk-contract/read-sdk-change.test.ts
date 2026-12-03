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

test('it outputs run=true and says the suite runs when a branch of the repository bumps the SDK', async () => {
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
      GITHUB_REPOSITORY: 'owner/nixie',
      HEAD_REPOSITORY: 'owner/nixie',
      HAS_MODEL_KEY: 'true',
    })
    .nothrow()
    .quiet();

  expect({
    exitCode: result.exitCode,
    output: readFileSync(ctx.outputPath, 'utf8'),
    summary: readFileSync(ctx.summaryPath, 'utf8'),
  }).toStrictEqual({
    exitCode: 0,
    output: 'run=true\n',
    summary: 'The pull request changes the Agent SDK version, so the contract suite runs.\n',
  });
});

test('it outputs run=false and says the suite is skipped when the diff is empty', async () => {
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
      GITHUB_REPOSITORY: 'owner/nixie',
      HEAD_REPOSITORY: 'owner/nixie',
      HAS_MODEL_KEY: 'true',
    })
    .nothrow()
    .quiet();

  expect({
    exitCode: result.exitCode,
    output: readFileSync(ctx.outputPath, 'utf8'),
    summary: readFileSync(ctx.summaryPath, 'utf8'),
  }).toStrictEqual({
    exitCode: 0,
    output: 'run=false\n',
    summary:
      'The pull request leaves the Agent SDK version alone, so the contract suite is skipped.\n',
  });
});

test('it outputs run=false and prints a warning annotation when a fork bumps the SDK', async () => {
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
          '--- a/bun.lock',
          '+++ b/bun.lock',
          '+    "@anthropic-ai/claude-agent-sdk@0.3.331": [],',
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
      GITHUB_REPOSITORY: 'owner/nixie',
      HEAD_REPOSITORY: 'contributor/nixie',
      HAS_MODEL_KEY: 'false',
    })
    .nothrow()
    .quiet();

  expect({
    exitCode: result.exitCode,
    stdout: result.stdout.toString(),
    output: readFileSync(ctx.outputPath, 'utf8'),
    summary: readFileSync(ctx.summaryPath, 'utf8'),
  }).toStrictEqual({
    exitCode: 0,
    stdout: expect.stringMatching(/^::warning title=SDK contract suite skipped::.*fork/u),
    output: 'run=false\n',
    summary: expect.stringMatching(/fork.*did not run.*by hand in an imp/su),
  });
});

test('it exits 1 with an error annotation when a branch bumps the SDK and the key is missing', async () => {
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
      GITHUB_REPOSITORY: 'owner/nixie',
      HEAD_REPOSITORY: 'owner/nixie',
      HAS_MODEL_KEY: 'false',
    })
    .nothrow()
    .quiet();

  expect({
    exitCode: result.exitCode,
    stdout: result.stdout.toString(),
    output: readFileSync(ctx.outputPath, 'utf8'),
    summary: readFileSync(ctx.summaryPath, 'utf8'),
  }).toStrictEqual({
    exitCode: 1,
    stdout: expect.stringMatching(
      /^::error title=SDK contract suite skipped::.*OPENROUTER_API_KEY/u,
    ),
    output: 'run=false\n',
    summary: expect.stringMatching(/no OPENROUTER_API_KEY secret/u),
  });
});

test('it exits 2 with its usage and writes no output when given an argument', async () => {
  const ctx = setupTest();

  const result = await $`${process.execPath} ${ctx.scriptPath} extra`
    .env({
      PATH: ctx.binPath,
      GITHUB_OUTPUT: ctx.outputPath,
      GITHUB_STEP_SUMMARY: ctx.summaryPath,
      GITHUB_REPOSITORY: 'owner/nixie',
      HEAD_REPOSITORY: 'owner/nixie',
      HAS_MODEL_KEY: 'true',
    })
    .nothrow()
    .quiet();

  expect({
    exitCode: result.exitCode,
    stderr: result.stderr.toString(),
    output: readFileSync(ctx.outputPath, 'utf8'),
  }).toStrictEqual({
    exitCode: 2,
    stderr: 'usage: read-sdk-change.ts\n',
    output: '',
  });
});
