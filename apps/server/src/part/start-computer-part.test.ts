import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { WidgetSolution } from '@heynixie/connectors/computer';
import { createOwnValueSet } from '@heynixie/credentials';
import { buildStubSandboxes, setupTestRecorder } from '@heynixie/sandbox/test-utils';
import { ignoreRejection } from '@zgeoff/std';
import { createFakeClock, runClockUntil } from '@zgeoff/testing/clock';
import { loadDeploymentConfig } from '../deployment/load-deployment-config';
import { loadSandboxManifest } from '../sandbox/load-sandbox-manifest';
import { buildCleanup } from '../server/build-cleanup';
import { buildRecordingFetch } from '../test-utils/build-recording-fetch';
import { writeBootFiles } from '../test-utils/write-boot-files';
import { createVaultSlot } from '../vault/create-vault-slot';
import { startComputerPart } from './start-computer-part';

async function setupTest() {
  const directory = await mkdtemp(join(tmpdir(), 'nixie-computer-part-'));

  onTestFinished(() => rm(directory, { recursive: true, force: true }));

  const files = await writeBootFiles(directory, 'http://127.0.0.1:9', {
    config: ['computer:', '  captcha_solver: { service: capsolver, key: solver-key }'],
    secrets: [],
  });

  const cleanup = buildCleanup();

  // onTestFinished runs its callbacks first in, first out, so the computer stops while the
  // recorder's writer still runs.
  onTestFinished(() => cleanup.stop());

  const testRecorder = await setupTestRecorder();

  const clock = createFakeClock({ startMs: 0 });
  let polls = 0;

  const recording = buildRecordingFetch((request) => {
    if (request.url.endsWith('/createTask')) {
      return Response.json({ errorId: 0, taskId: 'task-1' });
    }

    polls += 1;

    return polls < 2
      ? Response.json({ errorId: 0, status: 'processing' })
      : Response.json({ errorId: 0, status: 'ready', solution: { token: 'tok-1' } });
  });

  const computer = await startComputerPart({
    options: {
      sandbox: { adapter: 'test' },
      config: await loadDeploymentConfig(files.configPath),
      images: await loadSandboxManifest(files.manifestPath),
      cleanup,
      log: () => {},
      secrets: { ownValues: createOwnValueSet(), readSetting: () => 'unused' },
      vaultSlot: createVaultSlot(),
      fetch: recording.fetch,
    },
    adapter: buildStubSandboxes().adapter,
    log: testRecorder.log,
    clock,
    definitions: () => ({ snapshotHash: 'sha256:test' }),
  });

  return { clock, recording, solver: computer.toolOptions.solver };
}

test("it asks the CAPTCHA service through the server's fetch and waits on the server's clock", async () => {
  const ctx = await setupTest();

  let answer: WidgetSolution | undefined;

  ignoreRejection(
    (async () => {
      answer = await ctx.solver?.solveWidget({
        family: 'turnstile',
        siteKey: 'site-key-a',
        pageURL: 'https://forms.example/signup',
        waitMs: 60_000,
      });
    })(),
    'a failed solve leaves no answer, which fails the test',
  );

  await runClockUntil(ctx.clock, () => answer !== undefined, { maxMs: 60_000 });

  expect({
    answer,
    delays: ctx.clock.delays,
    requests: ctx.recording.requests,
  }).toStrictEqual({
    answer: { kind: 'solved', token: 'tok-1' },
    delays: [2000],
    requests: [
      { method: 'POST', url: 'https://api.capsolver.com/createTask' },
      { method: 'POST', url: 'https://api.capsolver.com/getTaskResult' },
      { method: 'POST', url: 'https://api.capsolver.com/getTaskResult' },
    ],
  });
});
