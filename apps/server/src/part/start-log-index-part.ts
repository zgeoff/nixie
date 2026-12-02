import type { Log } from '@heynixie/log/records';
import { toErrorFields } from '@heynixie/logger';
import type { LogIndex } from '@heynixie/memory';
import { startLogIndex } from '@heynixie/memory';
import type { ServerPartsOptions } from '../server/start-server';

// Starts the log's word and meaning indexes. The build runs in the background, so the server's
// start never waits for it, and the part logs how long each half took and how many messages it read.
export async function startLogIndexPart(
  options: Pick<ServerPartsOptions, 'cleanup' | 'encoder' | 'log'>,
  log: Pick<Log, 'deploymentKey' | 'writer'>,
): Promise<LogIndex> {
  const index = await startLogIndex({
    log,
    onBuilt: (report) => {
      options.log('log_index.built', { ...report });
    },
    onError: (error) => {
      options.log('log_index.failed', toErrorFields(error), 'error');
    },
    ...(options.encoder === null
      ? {}
      : {
          semanticSearch: {
            encoder: options.encoder,
            onError: (error: unknown) => {
              options.log('log_index.encoding_failed', toErrorFields(error));
            },
          },
        }),
  });

  await options.cleanup.defer(() => index.stop());

  return index;
}
