import { expect, test } from 'bun:test';
import { createProjectionStore } from '@heynixie/kernel/test-utils';
import { buildOwner } from '@heynixie/storage';
import { TIMERS_MIGRATIONS } from '../schema/timers-migrations.ts';
import type { TimersTables } from '../types.ts';
import { repeatProjection } from './repeat-projection.ts';

test('it refuses a repeat whose schedule can not be read, though the table keeps no schedule', async () => {
  const store = await createProjectionStore({
    owner: buildOwner<TimersTables>('timers', TIMERS_MIGRATIONS),
    projection: repeatProjection,
    readRows: (db) => db.selectFrom('timers_repeats').selectAll().execute(),
  });

  const appended = store.append(
    {
      kind: 'timers.repeat-set',
      subject: { type: 'timers.repeat', id: 'garden/a1' },
      clear: { topic: 'garden', afterMs: 1_800_000_000_000 },
      payload: {
        schedule: { repeat: { frequency: 'fortnightly' }, zone: 'UTC', catchUp: 'once' },
        payload: {},
      },
    },
    1_800_000_000_000,
  );

  await expect(appended).rejects.toThrow(
    'timers.repeat-set has no usable schedule.repeat.frequency',
  );
});
