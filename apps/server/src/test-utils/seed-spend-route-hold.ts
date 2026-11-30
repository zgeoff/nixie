import { systemClock } from '@heynixie/clock';
import { buildSpendSeeder } from '@heynixie/spend/test-utils';
import { startDataLog } from './start-data-log';
import type { BootFiles } from './write-boot-files';

interface RouteHold {
  readonly taskID: string;
  readonly route: string;
}

// A route at its limit, and the task that waits on it, as the log stands when nixie last ran with
// spend on. No nixie may hold the data's writer lock.
export async function seedSpendRouteHold(
  nixie: Pick<BootFiles, 'dataDir' | 'deploymentKey'>,
  hold: RouteHold,
): Promise<void> {
  const testLog = await startDataLog({
    dataDir: nixie.dataDir,
    deploymentKey: nixie.deploymentKey,
    clock: systemClock,
  });

  try {
    await buildSpendSeeder(testLog.context).routeHold(hold.taskID, hold.route);
  } finally {
    await testLog.writer.stop();
  }
}
