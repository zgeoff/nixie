import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { manualClock } from '@heynixie/core/test-utils';
import invariant from 'tiny-invariant';
import { callProbe } from '../call-probe.ts';
import { recordDelivery } from '../record-delivery.ts';
import { startScheduling } from '../start-scheduling.ts';
import { seedDamagedEvent } from './seed-damaged-event.ts';
import { seedStaleStore } from './seed-stale-store.ts';

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'scheduling-seed-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const path = join(folder, 'nixie.db');
  const rootKey = crypto.getRandomValues(new Uint8Array(32));
  const clock = manualClock(1_800_000_000_000);

  return {
    path,
    startHost: () =>
      startScheduling({ path, rootKey, clock, handlers: { garden: recordDelivery } }),
  };
}

test('it makes the next start rebuild, which opens every timer event in the log', async () => {
  const ctx = setupTest();

  const first = await ctx.startHost();

  await callProbe(first, 'probe.arm', {
    key: 'garden/a1',
    topic: 'garden',
    dueAtMs: 1_800_000_005_000,
    payload: {},
  });

  const set = first.history({ limit: 10 }).find((event) => event.kind === 'scheduling.set');

  invariant(set !== undefined);

  await first.stop();

  seedDamagedEvent(ctx.path, set.eventID);
  seedStaleStore(ctx.path);

  const started = ctx.startHost();

  expect(started).rejects.toThrow(/could not be opened/u);
});
