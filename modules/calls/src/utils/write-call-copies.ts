import type { APITables } from '@heynixie/api';
import { readOpenErasures } from '@heynixie/log/erasure';
import type { Log, WriteTransaction } from '@heynixie/log/records';
import { readRecords } from '@heynixie/log/records';

interface CallCopy {
  readonly thread?: string;
  readonly sources?: readonly number[];
  readonly result: number;
}

// Use the same copy edges as a device showing a record. A forget follows each edge.
export async function writeCallCopies(
  tx: WriteTransaction,
  log: Log,
  copy: CallCopy,
): Promise<void> {
  const current = { ...log, writer: { ...log.writer, db: tx } };

  const erasures = await readOpenErasures(current);

  if (erasures.some((row) => row.started.kind !== 'expiry')) {
    throw new Error('Call context changed during a forget');
  }

  if (copy.sources?.length === 0) {
    return;
  }

  const rows = await readRecords(current, {
    afterSequence: 0,
    beforeSequence: copy.result,
    order: 'newest',
    ...(copy.thread === undefined
      ? { sequences: copy.sources ?? [] }
      : {
          thread: copy.thread,
          kinds: [
            'owner_message' as const,
            'call.spoke' as const,
            'task_message' as const,
            'tool_result' as const,
            'model.reply' as const,
          ],
        }),
    limit: copy.sources?.length ?? 500,
  });

  const edges = rows
    .filter((entry) => entry.record.erasable.status === 'readable')
    .map((entry) => ({ source_sequence: entry.record.sequence, result_sequence: copy.result }));

  if (edges.length > 0) {
    await tx
      .$extendTables<APITables>()
      .insertInto('device_content_copies')
      .values(edges)
      .onConflict((conflict) => conflict.doNothing())
      .execute();
  }
}
