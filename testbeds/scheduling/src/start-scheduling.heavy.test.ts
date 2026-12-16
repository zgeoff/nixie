import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { manualClock } from '@heynixie/core/test-utils';
import { callProbe } from './call-probe.ts';
import { recordDelivery } from './record-delivery.ts';
import { startScheduling } from './start-scheduling.ts';

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'scheduling-crash-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const clock = manualClock(1_800_000_000_000);
  const rootKey = crypto.getRandomValues(new Uint8Array(32));
  const path = join(folder, 'nixie.db');

  return {
    clock,
    startHost: () =>
      startScheduling({ path, rootKey, clock, handlers: { garden: recordDelivery } }),

    // Runs a separate process that dies by SIGKILL in the middle of delivering, before its
    // transaction commits, and returns once it is dead.
    crashMidDelivery: async () => {
      const script = join(import.meta.dir, 'run-crashing-delivery.ts');
      const keyHex = Buffer.from(rootKey).toString('hex');

      const child = Bun.spawn(['bun', script, path, keyHex, String(clock.now())], {
        stdout: 'pipe',
        stderr: 'inherit',
      });

      onTestFinished(() => {
        child.kill('SIGKILL');
      });

      const reader = child.stdout.getReader();
      let said = '';

      while (!said.includes('delivering\n')) {
        const chunk = await reader.read();

        if (chunk.done) {
          throw new Error(
            `the child exited before delivering, after saying ${JSON.stringify(said)}`,
          );
        }

        said += new TextDecoder().decode(chunk.value);
      }

      child.kill('SIGKILL');

      return child.exited;
    },
  };
}

test('it delivers once, as attempt 1, after a process dies mid-delivery', async () => {
  const ctx = setupTest();

  const first = await ctx.startHost();

  await callProbe(first, 'probe.arm', {
    key: 'garden/a1',
    topic: 'garden',
    dueAtMs: 1_800_000_000_000,
    payload: {},
  });

  await first.stop();
  await ctx.crashMidDelivery();

  const running = await ctx.startHost();

  onTestFinished(() => running.stop());

  ctx.clock.advance(1000);

  await running.idle();

  ctx.clock.advance(1000);

  await running.idle();

  const deliveries = await callProbe(running, 'probe.deliveries', {});

  const fired = running
    .history({ limit: 1000 })
    .filter((event) => event.kind === 'scheduling.fired');

  expect(deliveries).toStrictEqual([
    { key: 'garden/a1', attempt: 1, dueAtMs: 1_800_000_000_000, payload: '{}' },
  ]);

  expect(fired).toHaveLength(1);
});
