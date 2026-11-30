import { systemClock } from '@heynixie/clock';
import { createPlanLoginsHolder } from '@heynixie/models';
import { buildStubModelMeter } from '@heynixie/models/test-utils';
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
    const seed = buildSpendSeeder({
      gateway: buildStubModelMeter(),
      log: testLog.context.log,
      clock: systemClock,
      zone: 'UTC',
      limits: { dayTurns: 1000, dayTurnCap: 2000, monthTurns: 20_000 },
      definitions: testLog.context.definitions,
      planLogins: createPlanLoginsHolder(),
    });

    await seed.routeHold(hold.taskID, hold.route);
  } finally {
    await testLog.writer.stop();
  }
}
