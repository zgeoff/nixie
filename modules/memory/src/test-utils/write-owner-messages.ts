import type { Log } from '@heynixie/log/records';
import { writeRecords } from '@heynixie/log/records';

export async function writeOwnerMessages(
  log: Log,
  texts: readonly string[],
): Promise<readonly number[]> {
  const records = await writeRecords(
    log,
    texts.map((text) => ({
      kind: 'owner_message',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      erasable: { text, spans: [{ start: 0, end: text.length, source: 'typed' }] },
    })),
  );

  return records.map((record) => record.sequence);
}
