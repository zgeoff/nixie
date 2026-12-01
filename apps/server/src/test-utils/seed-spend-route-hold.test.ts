import { expect, test } from 'bun:test';
import { systemClock } from '@heynixie/clock';
import { readSpendRouteHolds } from '@heynixie/spend';
import { seedSpendRouteHold } from './seed-spend-route-hold';
import { startDataLog } from './start-data-log';
import { startInProcessNixie } from './start-in-process-nixie';

test('it leaves a route hold in the log that the spend module reads', async () => {
  const holds = Promise.withResolvers<readonly { taskID: string; sinceMs: number }[]>();

  await startInProcessNixie({
    beforeStart: async (files) => {
      await seedSpendRouteHold(files, { taskID: 'conversation', route: 'plum-route' });

      const data = await startDataLog({
        dataDir: files.dataDir,
        deploymentKey: files.deploymentKey,
        clock: systemClock,
      });

      const read = await readSpendRouteHolds(data.writer.db, 'plum-route');

      holds.resolve(read);

      await data.writer.stop();
    },
  });

  const read = await holds.promise;

  expect(read).toStrictEqual([{ taskID: 'conversation', sinceMs: expect.toBeNumber() }]);
});
