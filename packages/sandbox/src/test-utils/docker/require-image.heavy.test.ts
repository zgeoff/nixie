import { expect, onTestFinished, test } from 'bun:test';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { requireImage } from './require-image.ts';

// A fake docker CLI that logs each call's first two words, answers image inspect with the given
// exit code, and answers pull after a pause with the given exit code and stderr.
function setupTest(inspectExit: number, pullExit: number) {
  const folder = mkdtempSync(join(tmpdir(), 'require-image-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const logPath = join(folder, 'calls.log');
  const dockerPath = join(folder, 'docker');

  writeFileSync(logPath, '');

  writeFileSync(
    dockerPath,
    [
      '#!/bin/sh',
      `echo "$1 $2" >> '${logPath}'`,
      `if [ "$1" = image ]; then exit ${String(inspectExit)}; fi`,
      'sleep 0.2',
      `if [ ${String(pullExit)} -ne 0 ]; then echo 'toomanyrequests: 429 Too Many Requests' >&2; fi`,
      `exit ${String(pullExit)}`,
    ].join('\n'),
  );

  chmodSync(dockerPath, 0o755);

  return {
    dockerPath,
    readCalls: () =>
      readFileSync(logPath, 'utf8')
        .split('\n')
        .filter((line) => line !== ''),
  };
}

test('it uses a local image as it is, with one inspect for parallel callers and no pull', async () => {
  const ctx = setupTest(0, 1);

  await Promise.all([1, 2, 3].map(() => requireImage(ctx.dockerPath, 'garden/bun@sha256:abc')));

  expect(ctx.readCalls()).toStrictEqual(['image inspect']);
});

test('it pulls a missing image once for parallel callers, and never again in the process', async () => {
  const ctx = setupTest(1, 0);

  await Promise.all([1, 2, 3].map(() => requireImage(ctx.dockerPath, 'garden/bun@sha256:abc')));

  await requireImage(ctx.dockerPath, 'garden/bun@sha256:abc');

  expect(ctx.readCalls()).toStrictEqual(['image inspect', 'pull --quiet']);
});

test('it fails every caller with one clear error when the image is absent and the pull fails, and pulls once', async () => {
  const ctx = setupTest(1, 1);

  const outcomes = await Promise.allSettled(
    [1, 2, 3].map(() => requireImage(ctx.dockerPath, 'garden/bun@sha256:abc')),
  );

  const later = await requireImage(ctx.dockerPath, 'garden/bun@sha256:abc').catch(
    (error: unknown) => (error instanceof Error ? error.message : String(error)),
  );

  const message =
    'the test image garden/bun@sha256:abc is not on this host, and docker pull failed: toomanyrequests: 429 Too Many Requests. Pull it once with docker pull garden/bun@sha256:abc, or wait until the registry allows pulls again, then rerun the tests';

  expect({
    reasons: outcomes.map((outcome) =>
      outcome.status === 'rejected' && outcome.reason instanceof Error
        ? outcome.reason.message
        : outcome.status,
    ),
    later,
    calls: ctx.readCalls(),
  }).toStrictEqual({
    reasons: [message, message, message],
    later: message,
    calls: ['image inspect', 'pull --quiet'],
  });
});

test('it checks each image on its own', async () => {
  const ctx = setupTest(1, 0);

  await Promise.all([
    requireImage(ctx.dockerPath, 'garden/bun@sha256:abc'),
    requireImage(ctx.dockerPath, 'garden/soil@sha256:def'),
  ]);

  expect(ctx.readCalls().toSorted()).toStrictEqual([
    'image inspect',
    'image inspect',
    'pull --quiet',
    'pull --quiet',
  ]);
});
