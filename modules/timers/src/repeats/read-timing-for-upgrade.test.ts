import { expect, test } from 'bun:test';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { createTimerParts } from '../create-timer-parts.ts';
import { readTimingForUpgrade } from './read-timing-for-upgrade.ts';

async function setupTest() {
  const parts = createTimerParts({ handlers: {} });

  const host = await startTestHost({ features: [parts.feature], startMs: Date.UTC(2030, 0, 1, 9) });

  return { host, parts };
}

test('it reads the shifted due time, calendar slot and handled progress of a repeat', async () => {
  const ctx = await setupTest();

  const first = Date.UTC(2030, 0, 1, 10);
  const second = Date.UTC(2030, 0, 2, 10);
  const postponed = Date.UTC(2030, 0, 2, 12);
  const key = 'garden/tray';

  await ctx.host.write(ctx.parts.feature, async (tx) => {
    await ctx.parts.timers.repeat(tx.wired, {
      key,
      topic: 'garden',
      schedule: { repeat: { frequency: 'daily', at: ['10:00'] }, zone: 'UTC', catchUp: 'skip' },
      payload: {},
    });

    await ctx.parts.timers.skip(tx.wired, key);
    await ctx.parts.timers.postpone(tx.wired, key, postponed);
  });

  const timing = await ctx.host.read(ctx.parts.feature, (tx) => readTimingForUpgrade(tx, key));

  expect(timing).toStrictEqual({
    kind: 'repeat',
    schedule: {
      repeat: { frequency: 'daily', at: ['10:00'], starts: '2030-01-01' },
      zone: 'UTC',
      catchUp: 'skip',
    },
    progress: {
      afterMs: first,
      handledKey: 'garden/tray|2030-01-01T10:00',
      slotMs: second,
      zone: null,
      dueAtMs: postponed,
      nextTryAtMs: postponed,
      timerKey: 'garden/tray|2030-01-02T10:00',
      isPostponed: true,
    },
  });
});
