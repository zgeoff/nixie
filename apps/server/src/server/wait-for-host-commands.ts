import type { Logger } from '@heynixie/logger';
import { toErrorFields } from '@heynixie/logger';
import type { ServerPartValues } from '../part/server-part-values';
import type { Cleanup, PartGraph } from '../types';
import type { ServerResetControl } from './build-server-reset';

export async function waitForHostCommands(
  graph: PartGraph<ServerPartValues>,
  work: Cleanup,
  log: Logger,
): Promise<ServerResetControl> {
  try {
    const [reset] = await Promise.all([graph.waitFor('reset'), graph.waitFor('host_commands')]);

    return reset;
  } catch (error) {
    try {
      await work.stop();
    } catch (stopError) {
      log('stop.failed', toErrorFields(stopError));
    }

    throw error;
  }
}
