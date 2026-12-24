import { expect, test } from 'bun:test';
import { TEST_IMAGE, setupTestRuntime } from '@heynixie/sandbox-docker/test-utils';
import { createScriptProcess } from '@heynixie/script-process';
import { systemClock } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { readGuestProgram } from './read-guest-program.ts';

test('it replays a script in a sandbox with no network, and goes on there after the sandbox slept', async () => {
  const guestScript = await readGuestProgram('script-guest');
  const docker = await setupTestRuntime();

  const process = createScriptProcess({ image: TEST_IMAGE, guestScript, clock: systemClock });
  const spec = { image: process.image, limits: process.limits, network: 'none' } as const;
  const id = crypto.randomUUID();

  const replay = () =>
    process.replay(
      { code: 'return 1 + 1', functions: [], startedAtMs: 0, zone: 'UTC', seed: '' },
      [],
      new AbortController().signal,
    );

  const guest = await docker.runtime.create(id, spec, process.answer);

  await process.start({ ...guest, sandboxID: id });

  const first = await replay();

  await docker.runtime.sleep(id);

  const woken = await docker.runtime.open(id, spec, process.answer);

  invariant(woken !== null, 'the sandbox slept, and is there still');

  await process.start({ ...woken, sandboxID: id });

  const second = await replay();

  expect([first, second]).toStrictEqual([
    { kind: 'ended', end: { kind: 'returned', value: 2 } },
    { kind: 'ended', end: { kind: 'returned', value: 2 } },
  ]);
});
