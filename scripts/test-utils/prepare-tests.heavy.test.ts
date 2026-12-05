import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStubBin, readStubCalls } from '@zgeoff/testing/bin';
import { prepareTests } from './prepare-tests';

async function setupTest() {
  const directory = await mkdtemp(join(tmpdir(), 'nixie-prepare-tests-'));

  onTestFinished(() => rm(directory, { recursive: true, force: true }));

  const binDir = join(directory, 'bin');
  const lines: string[] = [];

  return {
    binDir,
    lines,
    io: { env: { PATH: `${binDir}:/usr/bin:/bin` }, log: (line: string) => lines.push(line) },
  };
}

test('it runs each step in order, and says when each starts and ends', async () => {
  const ctx = await setupTest();

  createStubBin(ctx.binDir, 'bun');

  const code = prepareTests(ctx.io);
  const calls = readStubCalls(ctx.binDir).map((call) => call.argv);

  expect(code).toBe(0);

  expect(calls).toStrictEqual([
    ['run', 'models'],
    ['run', 'test:chromium'],
    ['run', 'test:bundles'],
    ['run', 'test:templates'],
  ]);

  expect(ctx.lines).toHaveLength(9);
  expect(ctx.lines[0]).toBe('prep: models');
  expect(ctx.lines[1]).toMatch(/^prep: models done in \d+ ms$/u);
  expect(ctx.lines[6]).toBe('prep: test:templates');
  expect(ctx.lines[7]).toMatch(/^prep: test:templates done in \d+ ms$/u);
  expect(ctx.lines[8]).toMatch(/^prep done in \d+\.\d s, starting tests$/u);
});

test('it stops at a failing step with its exit code, and runs no step after it', async () => {
  const ctx = await setupTest();

  createStubBin(ctx.binDir, 'bun', {
    answers: [{ args: ['run', 'models'] }, { args: ['run', 'test:chromium'], exitCode: 3 }],
  });

  const code = prepareTests(ctx.io);
  const calls = readStubCalls(ctx.binDir).map((call) => call.argv);

  expect(code).toBe(3);

  expect(calls).toStrictEqual([
    ['run', 'models'],
    ['run', 'test:chromium'],
  ]);

  expect(ctx.lines.at(-1)).toMatch(/^prep: test:chromium failed with exit code 3 after \d+ ms$/u);
  expect(ctx.lines.join('\n')).not.toContain('starting tests');
});

test('it fails the run when a step is killed by a signal', async () => {
  const ctx = await setupTest();

  createStubBin(ctx.binDir, 'bun', { script: '#!/bin/sh\nkill -KILL $PPID\nsleep 5\n' });

  const code = prepareTests(ctx.io, ['models', 'test:chromium']);

  expect(code).not.toBe(0);
  expect(ctx.lines.at(-1)).toMatch(/^prep: models failed with signal SIGKILL after \d+ ms$/u);
  expect(ctx.lines.join('\n')).not.toContain('starting tests');
});
