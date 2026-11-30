import type { Clock } from '@heynixie/clock';
import type { Writer } from '@heynixie/log/storage';
import { startTestWriter } from '@heynixie/log/test-utils';
import type { TasksContext } from '@heynixie/tasks/task';
import {
  buildTestDefinitionReaders,
  buildTestRunSettings,
  buildTestTaskRunners,
} from '@heynixie/tasks/test-utils';
import { buildServerLog } from '../server/build-server-log';

interface DataLogOptions {
  readonly dataDir: string;

  readonly deploymentKey: string;
  readonly clock: Clock;
}

export interface DataLog {
  readonly writer: Writer;
  readonly context: TasksContext;
}

export async function startDataLog(options: DataLogOptions): Promise<DataLog> {
  const writer = await startTestWriter({ dataDir: options.dataDir, clock: options.clock });

  const deploymentKey = await crypto.subtle.importKey(
    'raw',
    Buffer.from(options.deploymentKey, 'base64'),
    { name: 'AES-KW' },
    false,
    ['wrapKey', 'unwrapKey'],
  );

  return {
    writer,
    context: {
      log: buildServerLog(writer, deploymentKey),
      clock: options.clock,
      definitions: () => ({ snapshotHash: 'sha256:test' }),
      runSettings: buildTestRunSettings(),
      ...buildTestDefinitionReaders(),
      runners: buildTestTaskRunners(),
    },
  };
}
