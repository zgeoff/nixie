import { expect, onTestFinished, test } from 'bun:test';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runTestImagePull } from './run-test-image-pull.ts';

interface DockerOutcomes {
  readonly inspectError: string | null;
  readonly pullErrors: readonly string[];
}

// A fake docker CLI in a temp folder. It logs each call's first two words to calls.log beside it,
// fails image inspect with the text of inspect.err when that file exists, and fails the Nth pull
// with the text of pull-N.err when that file exists.
function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'run-test-image-pull-'));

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
      'folder=$(dirname "$0")',
      'echo "$1 $2" >> "$folder/calls.log"',
      'if [ "$1" = image ]; then error="$folder/inspect.err"; else',
      '  error="$folder/pull-$(grep -c "^pull" "$folder/calls.log").err"; fi',
      'if [ -f "$error" ]; then cat "$error" >&2; exit 1; fi',
    ].join('\n'),
  );

  chmodSync(dockerPath, 0o755);

  return {
    dockerPath,
    writeOutcomes: (outcomes: DockerOutcomes) => {
      if (outcomes.inspectError !== null) {
        writeFileSync(join(folder, 'inspect.err'), outcomes.inspectError);
      }

      for (const [index, error] of outcomes.pullErrors.entries()) {
        writeFileSync(join(folder, `pull-${String(index + 1)}.err`), error);
      }
    },

    // a child process logs each wait, as the fake docker logs each call
    clock: {
      sleep: async (delayMs: number) => {
        await Bun.spawn(['sh', '-c', 'echo "wait $1" >> "$2"', 'sh', String(delayMs), logPath])
          .exited;
      },
    },
    readCalls: () =>
      readFileSync(logPath, 'utf8')
        .split('\n')
        .filter((line) => line !== ''),
  };
}

test('it uses a local image as it is, with no pull', async () => {
  const ctx = setupTest();

  ctx.writeOutcomes({ inspectError: null, pullErrors: [] });

  await runTestImagePull(ctx.dockerPath, 'garden/bun@sha256:abc', [10, 20], ctx.clock);

  expect(ctx.readCalls()).toStrictEqual(['image inspect']);
});

test('it pulls again after each wait until a pull succeeds', async () => {
  const ctx = setupTest();

  ctx.writeOutcomes({
    inspectError: 'No such image',
    pullErrors: ['layer 1: not found', 'layer 2: not found'],
  });

  await runTestImagePull(ctx.dockerPath, 'garden/bun@sha256:abc', [10, 20, 30], ctx.clock);

  expect(ctx.readCalls()).toStrictEqual([
    'image inspect',
    'pull --quiet',
    'wait 10',
    'pull --quiet',
    'wait 20',
    'pull --quiet',
  ]);
});

test('it pulls again after a wait when the docker daemon answers neither inspect nor the first pull', async () => {
  const ctx = setupTest();

  ctx.writeOutcomes({
    inspectError: 'Cannot connect to the Docker daemon at unix:///var/run/docker.sock',
    pullErrors: ['Cannot connect to the Docker daemon at unix:///var/run/docker.sock'],
  });

  await runTestImagePull(ctx.dockerPath, 'garden/bun@sha256:abc', [10, 20], ctx.clock);

  expect(ctx.readCalls()).toStrictEqual([
    'image inspect',
    'pull --quiet',
    'wait 10',
    'pull --quiet',
  ]);
});

test('it fails with every pull error after a pull that follows the last wait', async () => {
  const ctx = setupTest();

  ctx.writeOutcomes({
    inspectError: 'No such image',
    pullErrors: ['layer 1: not found', 'layer 2: not found', 'layer 3: not found'],
  });

  const error = await runTestImagePull(
    ctx.dockerPath,
    'garden/bun@sha256:abc',
    [10, 20],
    ctx.clock,
  ).catch((error_: unknown) => (error_ instanceof Error ? error_.message : String(error_)));

  expect({ error, calls: ctx.readCalls() }).toStrictEqual({
    error:
      'docker pull garden/bun@sha256:abc failed 3 times: layer 1: not found | layer 2: not found | layer 3: not found. Pull it once with docker pull garden/bun@sha256:abc, or wait until the registry allows pulls again, then rerun the job',
    calls: ['image inspect', 'pull --quiet', 'wait 10', 'pull --quiet', 'wait 20', 'pull --quiet'],
  });
});
