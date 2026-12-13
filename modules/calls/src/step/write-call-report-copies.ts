import type { Log, WriteTransaction } from '@heynixie/log/records';
import type { TasksTables } from '@heynixie/tasks/task';
import { writeCallCopies } from '../utils/write-call-copies';

export async function writeCallReportCopies(
  tx: WriteTransaction,
  log: Log,
  thread: string,
  messageID: string,
) {
  const row = await tx
    .$extendTables<TasksTables>()
    .selectFrom('task_messages')
    .select('sent_sequence')
    .where('message_id', '=', messageID)
    .executeTakeFirstOrThrow();

  await writeCallCopies(tx, log, { thread, result: row.sent_sequence });
}
