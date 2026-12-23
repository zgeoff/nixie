import { expect, onTestFinished, test } from 'bun:test';
import { chmodSync, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HostSilentError } from '@heynixie/sandbox';
import { waitFor } from '@zgeoff/testing';
import { startDockerRuntime } from './start-docker-runtime.ts';

// A runtime on a fake docker CLI, which runs the test's script for each command by its first word
// and answers every other command well.
function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'docker-runtime-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const dockerPath = join(folder, 'docker');

  return {
    folder,
    writeCLI: (scripts: Readonly<Record<string, string>>) => {
      const cases = Object.entries(scripts).map(([name, script]) => `${name}) ${script} ;;`);

      writeFileSync(
        dockerPath,
        ['#!/bin/sh', `cd '${folder}' || exit 1`, 'case "$1" in', ...cases, 'esac'].join('\n'),
      );

      chmodSync(dockerPath, 0o755);
    },
    runtime: startDockerRuntime({ dockerPath, relayScript: '' }),
    spec: {
      image: 'garden/bun@sha256:abc',
      limits: { vcpus: 1, memoryMiB: 256, diskMiB: 1024 },
      network: 'none' as const,
    },
  };
}

test('it says that the host is silent for a command that no daemon answered', async () => {
  const ctx = setupTest();
  const refusal = "echo 'Cannot connect to the Docker daemon' >&2; exit 1";

  ctx.writeCLI({ exec: refusal, version: refusal });

  const guest = await ctx.runtime.create('box-1', ctx.spec, null);

  await expect(guest.exec({ argv: ['ls'] })).rejects.toBeInstanceOf(HostSilentError);
});

test('it gives the result of a command that only prints what docker says without a daemon', async () => {
  const ctx = setupTest();

  ctx.writeCLI({ exec: "echo 'Cannot connect to the Docker daemon' >&2; exit 3" });

  const guest = await ctx.runtime.create('box-1', ctx.spec, null);
  const result = await guest.exec({ argv: ['ls'] });

  expect(result.code).toBe(3);
});

test('it ends a command by its signal while it still asks whether the daemon answers', async () => {
  const ctx = setupTest();

  const ended = new AbortController();

  ctx.writeCLI({
    exec: "echo 'Cannot connect to the Docker daemon' >&2; exit 1",
    version: 'touch asked; exec sleep 60',
  });

  const guest = await ctx.runtime.create('box-1', ctx.spec, null);

  const running = guest.exec({ argv: ['ls'] }, ended.signal);

  await waitFor(() => {
    expect(existsSync(join(ctx.folder, 'asked'))).toBeTrue();
  });

  ended.abort(new Error('the turn was stopped'));

  await expect(running).rejects.toThrow('the turn was stopped');
});
