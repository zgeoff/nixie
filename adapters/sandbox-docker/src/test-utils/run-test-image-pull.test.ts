import { expect, onTestFinished, test } from 'bun:test';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runTestImagePull } from './run-test-image-pull.ts';

// A fake docker CLI that logs each call's first two words, answers image inspect with the given
// exit code, and fails each pull until the given number of pulls have failed.
function setupTest(inspectExit: number, failedPulls: number) {
  const folder = mkdtempSync(join(tmpdir(), 'run-test-image-pull-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const logPath = join(folder, 'calls.log');
  const dockerPath = join(folder, 'docker');
  const waitsMs: number[] = [];

  writeFileSync(logPath, '');

  writeFileSync(
    dockerPath,
    [
      '#!/bin/sh',
      `echo "$1 $2" >> '${logPath}'`,
      `if [ "$1" = image ]; then exit ${String(inspectExit)}; fi`,
      `pulls=$(grep -c '^pull' '${logPath}')`,
      `if [ "$pulls" -le ${String(failedPulls)} ]; then echo "layer $pulls: not found" >&2; exit 1; fi`,
      'exit 0',
    ].join('\n'),
  );

  chmodSync(dockerPath, 0o755);

  return {
    dockerPath,
    waitsMs,
    sleep: (durationMs: number) => {
      waitsMs.push(durationMs);

      return Promise.resolve();
    },
    readCalls: () =>
      readFileSync(logPath, 'utf8')
        .split('\n')
        .filter((line) => line !== ''),
  };
}

test('it uses a local image as it is, with no pull', async () => {
  const ctx = setupTest(0, 0);

  await runTestImagePull(ctx.dockerPath, 'garden/bun@sha256:abc', [10, 20], ctx.sleep);

  expect({ calls: ctx.readCalls(), waitsMs: ctx.waitsMs }).toStrictEqual({
    calls: ['image inspect'],
    waitsMs: [],
  });
});

test('it pulls again after each wait until a pull succeeds', async () => {
  const ctx = setupTest(1, 2);

  await runTestImagePull(ctx.dockerPath, 'garden/bun@sha256:abc', [10, 20, 30], ctx.sleep);

  expect({ calls: ctx.readCalls(), waitsMs: ctx.waitsMs }).toStrictEqual({
    calls: ['image inspect', 'pull --quiet', 'pull --quiet', 'pull --quiet'],
    waitsMs: [10, 20],
  });
});

test('it fails with every pull error once the last wait has passed', async () => {
  const ctx = setupTest(1, 3);
  const pulled = runTestImagePull(ctx.dockerPath, 'garden/bun@sha256:abc', [10, 20], ctx.sleep);

  await expect(pulled).rejects.toThrowWithMessage(
    Error,
    'docker pull garden/bun@sha256:abc failed 3 times: layer 1: not found | layer 2: not found | layer 3: not found. Pull it once with docker pull garden/bun@sha256:abc, or wait until the registry allows pulls again, then rerun the job',
  );
});
