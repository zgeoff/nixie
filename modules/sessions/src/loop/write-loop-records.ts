import type { LogRecord, LogTables, RecordInput, WriteTransaction } from '@heynixie/log/records';
import { withWriteTransaction, writeRecordsInTransaction } from '@heynixie/log/records';
import { modelMessageCodec, modelRequestEndedCodec } from '@heynixie/models';
import { requireLease } from '@heynixie/tasks/runner';
import type { StepInput, TasksContext } from '@heynixie/tasks/task';
import { sql } from 'kysely';

export interface LoopWrite {
  // throws when the step may store nothing more; it runs after the lease check
  readonly requireUncut: (tx: WriteTransaction) => Promise<void>;

  // with it, the records go in only while no message and no end names that request
  readonly openRequest?: number;

  // builds more records from the ones written, which go in the same transaction after them
  readonly after?: (written: readonly LogRecord[]) => readonly RecordInput[];
}

// Writes the records in one transaction that first checks the step's lease and its cut. With
// `openRequest`, a request ends once whichever step started it; it gives null when the request has
// ended. With `after`, a record can name the sequence of one written before it.
export function writeLoopRecords(
  context: Pick<TasksContext, 'clock' | 'log'>,
  input: Pick<StepInput, 'lease' | 'taskID'>,
  records: readonly RecordInput[],
  write: LoopWrite,
): Promise<readonly LogRecord[] | null> {
  return withWriteTransaction(context.log.writer, async (tx) => {
    await requireLease(tx, input.lease, context.clock.now());

    await write.requireUncut(tx);

    const openRequest = write.openRequest;
    const isEnded = openRequest === undefined ? false : await probeRequestEnded(tx, openRequest);

    if (isEnded) {
      return null;
    }

    const toThread = (inputs: readonly RecordInput[]) =>
      inputs.map((record) => ({ ...record, thread: input.taskID }));

    const written = await writeRecordsInTransaction(tx, context.log, toThread(records));

    if (write.after === undefined) {
      return written;
    }

    const added = await writeRecordsInTransaction(tx, context.log, toThread(write.after(written)));

    return [...written, ...added];
  });
}

async function probeRequestEnded(tx: WriteTransaction, request: number): Promise<boolean> {
  const row = await tx
    .$extendTables<LogTables>()
    .selectFrom('records')
    .select('sequence')
    .where('kind', 'in', [modelMessageCodec.kind, modelRequestEndedCodec.kind])
    .where(sql`json_extract(payload, '$.request')`, '=', request)
    .limit(1)
    .executeTakeFirst();

  return row !== undefined;
}
