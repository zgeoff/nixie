import { proposalsProjection } from '@heynixie/api';
import type { Clock } from '@heynixie/clock';
import type { Log } from '@heynixie/log/records';
import { logProjections } from '@heynixie/log/records';
import type { Writer } from '@heynixie/log/storage';
import { startTestWriter } from '@heynixie/log/test-utils';
import { memoryProjections } from '@heynixie/memory';
import { notebookProjections } from '@heynixie/notebook';
import { placesProjection } from '@heynixie/policy/place';
import { remindersProjections } from '@heynixie/reminders';
import { sandboxesProjection } from '@heynixie/sandbox';
import { tasksProjections } from '@heynixie/tasks/task';
import { triggersProjections } from '@heynixie/triggers/source';

export async function startTestLog(
  dataDir: string,
  clock?: Clock,
): Promise<Log & { readonly writer: Writer }> {
  const options = clock === undefined ? { dataDir } : { dataDir, clock };

  const writer = await startTestWriter(options);

  const deploymentKey = await crypto.subtle.generateKey({ name: 'AES-KW', length: 256 }, false, [
    'wrapKey',
    'unwrapKey',
  ]);

  return {
    writer,
    deploymentKey,
    projections: [
      ...logProjections,
      ...tasksProjections,
      ...triggersProjections,
      ...remindersProjections,
      sandboxesProjection,
      ...memoryProjections,
      ...notebookProjections,
      placesProjection,
      proposalsProjection,
    ],
  };
}
