import type { LogRecord, RecordAttachments } from '@heynixie/log/records';
import { readRecordAttachments, readRecords } from '@heynixie/log/records';
import { startTestWriter } from '@heynixie/log/test-utils';

export interface TestLogRecord extends LogRecord {
  readonly attachments: RecordAttachments;
}

// Every record in the log, a page at a time, with its erasable fields and attachments decrypted.
export async function readTestRecords(
  dataDir: string,
  deploymentKey: string,
): Promise<TestLogRecord[]> {
  const key = await crypto.subtle.importKey(
    'raw',
    Buffer.from(deploymentKey, 'base64'),
    'AES-KW',
    false,
    ['wrapKey', 'unwrapKey'],
  );

  const writer = await startTestWriter({ dataDir });

  const log = { writer, deploymentKey: key };
  const records: TestLogRecord[] = [];

  try {
    for (;;) {
      const entries = await readRecords(log, {
        afterSequence: records.at(-1)?.sequence ?? 0,
      });

      if (entries.length === 0) {
        return records;
      }

      const attachments = await readRecordAttachments(
        log,
        entries.map((entry) => entry.record.sequence),
      );

      for (const entry of entries) {
        records.push({
          ...entry.record,
          attachments: attachments.get(entry.record.sequence) ?? { status: 'none' },
        });
      }
    }
  } finally {
    await writer.stop();
  }
}
