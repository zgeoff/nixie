import type { LogRecord } from '@heynixie/log/records';
import { readRecords } from '@heynixie/log/records';
import { startTestWriter } from '@heynixie/log/test-utils';

export async function readTestRecords(
  dataDir: string,
  deploymentKey: string,
): Promise<LogRecord[]> {
  const key = await crypto.subtle.importKey(
    'raw',
    Buffer.from(deploymentKey, 'base64'),
    'AES-KW',
    false,
    ['wrapKey', 'unwrapKey'],
  );

  const writer = await startTestWriter({ dataDir });

  try {
    const entries = await readRecords({ writer, deploymentKey: key }, { afterSequence: 0 });

    return entries.map((entry) => entry.record);
  } finally {
    await writer.stop();
  }
}
