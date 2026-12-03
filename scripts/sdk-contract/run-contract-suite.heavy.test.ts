import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStubBin } from '@zgeoff/testing/bin';
import { $ } from 'bun';

function setupTest() {
  const directory = mkdtempSync(join(tmpdir(), 'nixie-contract-suite-'));

  onTestFinished(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  const summaryPath = join(directory, 'summary');

  writeFileSync(summaryPath, '');

  return {
    binPath: join(directory, 'bin'),
    runnerTemp: directory,
    summaryPath,
    scriptPath: join(import.meta.dir, 'run-contract-suite.ts'),
  };
}

test('it exits 1 with an error annotation when the lane passes with every test skipped', async () => {
  const ctx = setupTest();

  createStubBin(ctx.binPath, 'bun', {
    script: [
      '#!/bin/sh',
      `printf '%s' '<testsuites name="bun test" tests="27" assertions="0" failures="0" skipped="27">\n</testsuites>' > '${join(ctx.runnerTemp, 'sdk-contract-junit.xml')}'`,
      '',
    ].join('\n'),
  });

  const result = await $`${process.execPath} ${ctx.scriptPath}`
    .env({ PATH: ctx.binPath, GITHUB_STEP_SUMMARY: ctx.summaryPath, RUNNER_TEMP: ctx.runnerTemp })
    .nothrow()
    .quiet();

  expect({
    exitCode: result.exitCode,
    stdout: result.stdout.toString(),
    summary: readFileSync(ctx.summaryPath, 'utf8'),
  }).toStrictEqual({
    exitCode: 1,
    stdout: expect.stringMatching(
      /^::error title=SDK contract suite proved nothing::.*27 of 27 tests skipped/mu,
    ),
    summary: expect.stringMatching(/27 of 27 tests skipped/u),
  });
});

test('it runs the lane with a JUnit report and exits 0 when a test passed', async () => {
  const ctx = setupTest();

  const bun = createStubBin(ctx.binPath, 'bun', {
    script: [
      '#!/bin/sh',
      `printf '%s' '<testsuites name="bun test" tests="27" assertions="37" failures="0" skipped="3">\n</testsuites>' > '${join(ctx.runnerTemp, 'sdk-contract-junit.xml')}'`,
      '',
    ].join('\n'),
  });

  const result = await $`${process.execPath} ${ctx.scriptPath}`
    .env({ PATH: ctx.binPath, GITHUB_STEP_SUMMARY: ctx.summaryPath, RUNNER_TEMP: ctx.runnerTemp })
    .nothrow()
    .quiet();

  expect({
    exitCode: result.exitCode,
    argv: bun.readCalls().map((call) => call.argv),
    summary: readFileSync(ctx.summaryPath, 'utf8'),
  }).toStrictEqual({
    exitCode: 0,
    argv: [
      [
        'run',
        'test:model-api',
        '--reporter=junit',
        `--reporter-outfile=${join(ctx.runnerTemp, 'sdk-contract-junit.xml')}`,
      ],
    ],
    summary: '',
  });
});

test('it keeps the exit code of a lane that failed', async () => {
  const ctx = setupTest();

  createStubBin(ctx.binPath, 'bun', {
    answers: [{ args: ['run', 'test:model-api'], exitCode: 1 }],
  });

  const result = await $`${process.execPath} ${ctx.scriptPath}`
    .env({ PATH: ctx.binPath, GITHUB_STEP_SUMMARY: ctx.summaryPath, RUNNER_TEMP: ctx.runnerTemp })
    .nothrow()
    .quiet();

  expect({
    exitCode: result.exitCode,
    summary: readFileSync(ctx.summaryPath, 'utf8'),
  }).toStrictEqual({ exitCode: 1, summary: '' });
});
