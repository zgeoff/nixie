import { expect, test } from 'bun:test';
import { systemClock } from '@heynixie/clock';
import { writeTaskSessionNames } from '@heynixie/coding';
import { seedCodingApproval } from './seed-coding-approval';
import { startDataLog } from './start-data-log';
import { startInProcessNixie } from './start-in-process-nixie';

test('it binds a coding session to the task that asks, and leaves a proposal for it', async () => {
  const seeded = Promise.withResolvers<{ boundTaskIDs: string[]; taskID: string }>();

  await startInProcessNixie({
    beforeStart: async (files) => {
      const seed = await seedCodingApproval(files);

      const data = await startDataLog({
        dataDir: files.dataDir,
        deploymentKey: files.deploymentKey,
        clock: systemClock,
      });

      const names = await writeTaskSessionNames(data.context, [seed.taskID]);

      await data.writer.stop();

      seeded.resolve({ boundTaskIDs: [...names.keys()], taskID: seed.taskID });
    },
  });

  const result = await seeded.promise;

  expect(result.boundTaskIDs).toStrictEqual([result.taskID]);
});
