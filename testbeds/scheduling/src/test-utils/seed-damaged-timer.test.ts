import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { manualClock } from '@heynixie/core/test-utils';
import { callProbe } from '../call-probe.ts';
import { recordDelivery } from '../record-delivery.ts';
import { startScheduling } from '../start-scheduling.ts';
import { seedDamagedTimer } from './seed-damaged-timer.ts';

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'scheduling-seed-'));

  onTestFinished(() => rmSync(folder, { recursive: true, force: true }));

  const path = join(folder, 'nixie.db');
  const rootKey = crypto.getRandomValues(new Uint8Array(32));
  const clock = manualClock(1_800_000_000_000);

  return {
    path,
    startHost: () =>
      startScheduling({ path, rootKey, clock, handlers: { garden: recordDelivery } }),
  };
}

test('it leaves the timer pending with a payload that is not a JSON object', async () => {
  const ctx = setupTest();

  const first = await ctx.startHost();

  await callProbe(first, 'probe.arm', {
    key: 'garden/a1',
    topic: 'garden',
    dueAtMs: 1_800_000_005_000,
    payload: {},
  });

  await first.stop();

  seedDamagedTimer(ctx.path, 'garden/a1');

  const running = await ctx.startHost();

  onTestFinished(() => running.stop());

  const timer = await callProbe(running, 'probe.timer', { key: 'garden/a1' });

  expect(timer).toMatchObject({ state: 'pending', payload: '[]' });
});
