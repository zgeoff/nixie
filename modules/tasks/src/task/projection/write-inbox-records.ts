import type { LogRecord, RecordInput } from '@heynixie/log/records';
import { withWriteTransaction } from '@heynixie/log/records';
import { writeInboxRecordsInTransaction } from '../../inbox/write-inbox-records-in-transaction';
import { waitAtFaultPoint } from '../../lease/wait-at-fault-point';
import type { TasksContext } from '../../types';

export async function writeInboxRecords(
  context: Pick<TasksContext, 'log'>,
  inputs: readonly RecordInput[],
): Promise<readonly LogRecord[]> {
  const records = await withWriteTransaction(context.log.writer, (tx) =>
    writeInboxRecordsInTransaction(tx, context, inputs),
  );

  if (NIXIE_TEST_BUILD) {
    for (const record of records) {
      await waitAtFaultPoint('inbox.write.after', { kind: 'task', id: record.thread });
    }
  }

  return records;
}
