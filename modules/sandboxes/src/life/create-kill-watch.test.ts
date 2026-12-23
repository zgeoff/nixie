import { expect, test } from 'bun:test';
import { manualClock } from '@heynixie/kernel/test-utils';
import { createKillWatch } from './create-kill-watch.ts';
import type { GuestKills } from './create-kill-watch.ts';

test('it tells of one kill once when a sleep and a destroy read the count at the same time', async () => {
  const told: GuestKills[] = [];

  const watch = createKillWatch(manualClock(0), (kills) => {
    told.push(kills);
  });

  watch.watch({
    id: 'box-1',
    kind: 'press.run',
    guest: { readMemoryKills: () => Promise.resolve({ kind: 'count', kills: 1 }) },
    isNew: true,
  });

  await Promise.all([watch.readRise('box-1'), watch.readRise('box-1')]);

  expect(told).toStrictEqual([{ sandboxID: 'box-1', kind: 'press.run', kills: 1 }]);
});
