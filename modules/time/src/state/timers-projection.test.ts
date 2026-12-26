import { expect, test } from 'bun:test';
import { createProjectionStore } from '@heynixie/kernel/test-utils';
import { buildOwner } from '@heynixie/storage';
import { TIME_MIGRATIONS } from '../schema/time-migrations.ts';
import type { TimeTables, TriggerName } from '../types.ts';
import { TIMERS_PROJECTION } from './timers-projection.ts';

async function setupTest() {
  const projection = await createProjectionStore({
    owner: buildOwner<TimeTables>('time', TIME_MIGRATIONS),
    projection: TIMERS_PROJECTION,
    readRows: (db) => db.selectFrom('time_timers').selectAll().orderBy('wait_id').execute(),
  });

  return {
    ...projection,
    arm: (waitID: string, name: TriggerName, timerKey: string) =>
      projection.append(
        {
          kind: 'time.armed',
          subject: { type: 'time.timer', id: waitID },
          clear: { name, timerKey },
        },
        1_800_000_000_000,
      ),
    clear: (waitID: string) =>
      projection.append(
        { kind: 'time.cleared', subject: { type: 'time.timer', id: waitID } },
        1_800_000_001_000,
      ),
  };
}

test('it keeps the newest timer of each wait that has one, live and after a rebuild', async () => {
  const ctx = await setupTest();

  await ctx.arm('wait-1', 'repeats', 'wait-1/first');
  await ctx.arm('wait-1', 'repeats', 'wait-1/second');
  await ctx.arm('wait-2', 'at', 'wait-2/1800000500000');
  await ctx.clear('wait-2');

  const rows = await ctx.readLiveAndRebuilt();

  const kept = [{ wait_id: 'wait-1', name: 'repeats' as const, timer_key: 'wait-1/second' }];

  expect(rows).toStrictEqual({ live: kept, rebuilt: kept });
});
