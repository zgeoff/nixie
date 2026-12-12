import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startE2ENixie, writeReleaseBundle } from '@heynixie/server/test-utils';

async function setupTest() {
  const directory = await mkdtemp(join(tmpdir(), 'nixie-release-loop-'));

  onTestFinished(() => rm(directory, { recursive: true, force: true }));

  return { outdir: join(directory, 'out') };
}

test('it loads a release bundle with the conversation, task and checker roles on a loop profile, and retries adding its images to the imp host before its runners start', async () => {
  const ctx = await setupTest();

  await writeReleaseBundle(ctx.outdir);

  const nixie = await startE2ENixie({
    release: join(ctx.outdir, 'main.js'),
    isDataEmpty: true,
    isLoopHarness: true,
    loopRoles: ['checker'],
  });

  const release = nixie.harness.start();

  const retry = await release.waitForLogEvent('start.retry');

  expect(retry).toMatchObject({ event: 'start.retry', step: 'add_images' });
});

test('it refuses to start a release bundle with the call role on a loop profile, and says which harness to set', async () => {
  const ctx = await setupTest();

  await writeReleaseBundle(ctx.outdir);

  const nixie = await startE2ENixie({
    release: join(ctx.outdir, 'main.js'),
    isDataEmpty: true,
    isLoopHarness: true,
    loopRoles: ['checker', 'call'],
  });

  const release = nixie.harness.start();

  const exit = await release.exited;

  expect({ code: exit.code, output: release.readOutput() }).toMatchObject({
    code: 1,
    output: expect.stringContaining(
      'the call role runs on the profile scripted, whose loop harness serves no call role, because a call answers and hangs up at the end of each task step, and a turn on it spans steps; set roles.call to a profile with harness: agent-sdk',
    ),
  });
});

test('it refuses to start a release bundle with a role on a loop profile and no loop image, and names the image', async () => {
  const ctx = await setupTest();

  await writeReleaseBundle(ctx.outdir);

  const nixie = await startE2ENixie({
    release: join(ctx.outdir, 'main.js'),
    isDataEmpty: true,
    isLoopHarness: true,
  });

  const release = nixie.harness.startRelease(join(ctx.outdir, 'main.js'), [
    'conversation',
    'fetch',
    'code',
    'codex',
    'computer',
    'render',
  ]);

  const exit = await release.exited;

  expect({ code: exit.code, output: release.readOutput() }).toMatchObject({
    code: 1,
    output: expect.stringContaining(
      'the profile scripted on the loop harness needs the loop image',
    ),
  });
});
