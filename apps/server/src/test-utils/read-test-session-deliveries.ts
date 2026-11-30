import { logProjections } from '@heynixie/log/records';
import { startTestWriter } from '@heynixie/log/test-utils';
import type { SessionDeliveries } from '@heynixie/sessions/turn';
import { readSessionDeliveries } from '@heynixie/sessions/turn';

export async function readTestSessionDeliveries(
  dataDir: string,
  deploymentKey: string,
  taskID: string,
): Promise<SessionDeliveries> {
  const key = await crypto.subtle.importKey(
    'raw',
    Buffer.from(deploymentKey, 'base64'),
    'AES-KW',
    false,
    ['wrapKey', 'unwrapKey'],
  );

  const writer = await startTestWriter({ dataDir });

  try {
    return await readSessionDeliveries(
      { log: { writer, deploymentKey: key, projections: logProjections } },
      taskID,
    );
  } finally {
    await writer.stop();
  }
}
