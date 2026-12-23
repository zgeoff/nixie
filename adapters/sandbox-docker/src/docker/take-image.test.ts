import { expect, onTestFinished, test } from 'bun:test';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { takeImage } from './take-image.ts';

// A fake docker CLI that logs each call's first word. It holds no image until a pull ends well, and
// runs the script for a pull.
function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'take-image-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const dockerPath = join(folder, 'docker');

  const writePull = (script: string) => {
    writeFileSync(
      dockerPath,
      [
        '#!/bin/sh',
        `echo "$1" >> '${folder}/calls.log'`,
        `if [ "$1" = image ]; then [ -e '${folder}/held' ]; exit; fi`,
        `${script} && touch '${folder}/held'`,
      ].join('\n'),
    );

    chmodSync(dockerPath, 0o755);
  };

  return {
    dockerPath,
    writePull,
    signal: new AbortController().signal,
    readCalls: () => readFileSync(join(folder, 'calls.log'), 'utf8').trim().split('\n'),
  };
}

test('it pulls a missing image, and pulls nothing once the host holds it', async () => {
  const ctx = setupTest();

  ctx.writePull('true');

  await takeImage(ctx.dockerPath, 'garden/bun@sha256:abc', ctx.signal);
  await takeImage(ctx.dockerPath, 'garden/bun@sha256:abc', ctx.signal);

  expect(ctx.readCalls()).toStrictEqual(['image', 'pull', 'image']);
});

test('it pulls again after a pull that failed', async () => {
  const ctx = setupTest();

  ctx.writePull("echo 'manifest unknown' >&2; false");

  const [failed] = await Promise.allSettled([
    takeImage(ctx.dockerPath, 'garden/bun@sha256:abc', ctx.signal),
  ]);

  ctx.writePull('true');

  await takeImage(ctx.dockerPath, 'garden/bun@sha256:abc', ctx.signal);

  expect({ failed: failed.status, calls: ctx.readCalls() }).toStrictEqual({
    failed: 'rejected',
    calls: ['image', 'pull', 'image', 'pull'],
  });
});

test('it ends a pull that hangs once its signal aborts', async () => {
  const ctx = setupTest();

  const ended = new AbortController();

  ctx.writePull('exec sleep 60');

  const taking = takeImage(ctx.dockerPath, 'garden/bun@sha256:abc', ended.signal);

  ended.abort(new Error('nixie stopped'));

  await expect(taking).rejects.toThrow('nixie stopped');
});
