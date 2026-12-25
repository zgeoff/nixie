import { expect, test } from 'bun:test';
import { defineFeature } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { readWakeLimit } from '../settings/read-wake-limit.ts';
import { tasksSettings } from '../settings/tasks-settings.ts';
import type { TasksTables } from '../types.ts';
import { WORK_MIGRATIONS } from '../work/schema/work-migrations.ts';
import { seedSettingsFault } from './seed-settings-fault.ts';

async function setupTest() {
  // The settings of tasks on their own, with none of the work.
  const kit = defineFeature<TasksTables>()({
    name: 'tasks',
    subjects: {
      task: { shortIDPrefix: 'tsk', forget: 'plain' },
      run: { shortIDPrefix: 'trn', forget: 'plain' },
      settings: { shortIDPrefix: 'tse', forget: 'plain' },
    },
    migrations: WORK_MIGRATIONS,
  });

  const settings = kit.feature({
    operations: {},
    projections: [kit.projection(tasksSettings.projection)],
  });

  const testHost = await startTestHost({ features: [settings] });

  for (const wakeLimit of [6, 7]) {
    await testHost.write(settings, (tx) => tasksSettings.change(tx, { wakeLimit }));
  }

  return {
    store: testHost.store,
    read: () => testHost.read(settings, readWakeLimit),
    readAfterRestart: async () => {
      const restarted = await testHost.restart([settings]);

      return restarted.read(settings, readWakeLimit);
    },
  };
}

test.each([
  { fault: 'skipped', restarted: { times: 7, isDamaged: false, isWhole: true } },
  { fault: 'damaged', restarted: { times: 20, isDamaged: true, isWhole: false } },
] as const)('it leaves $fault settings, and a restart reads what it still can', async (row) => {
  const ctx = await setupTest();

  await seedSettingsFault(ctx.store, row.fault);

  const seeded = await ctx.read();
  const restarted = await ctx.readAfterRestart();

  expect({ seeded, restarted }).toStrictEqual({
    seeded: { times: 20, isDamaged: true, isWhole: false },
    restarted: row.restarted,
  });
});
