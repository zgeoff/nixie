import type { LogTables, WriteTransaction } from '@heynixie/log/records';
import { withWriteTransaction, writeRecordsInTransaction } from '@heynixie/log/records';
import { modelReplyCodec } from '@heynixie/models';
import { requireLease } from '@heynixie/tasks/runner';
import type { StepInput } from '@heynixie/tasks/task';
import { sql } from 'kysely';
import type { ConversationRun } from '../types';
import type { ReplyVoids } from '../utils/build-reply-voids';
import { buildReplyVoids } from '../utils/build-reply-voids';

// Voids the replies of the attempts that do not keep them, in one transaction behind the lease. A
// runner that lost its lease writes nothing: the next step's sweep voids what it left. A reply that
// its writer marked kept stands whatever became of its step, so no void names it.
export async function writeReplyVoids(
  run: Pick<ConversationRun, 'context'>,
  input: Pick<StepInput, 'lease' | 'taskID'>,
  voids: readonly ReplyVoids[],
): Promise<void> {
  const sequences = voids.flatMap((group) => group.sequences);

  if (sequences.length === 0) {
    return;
  }

  const context = run.context;

  await withWriteTransaction(context.log.writer, async (tx) => {
    await requireLease(tx, input.lease, context.clock.now());

    const kept = await readKeptReplies(tx, sequences);

    const records = voids.flatMap((group) =>
      buildReplyVoids(
        context,
        { ...group, sequences: group.sequences.filter((sequence) => !kept.has(sequence)) },
        input.taskID,
      ),
    );

    await writeRecordsInTransaction(tx, context.log, records);
  });
}

async function readKeptReplies(
  tx: WriteTransaction,
  sequences: readonly number[],
): Promise<ReadonlySet<number>> {
  const rows = await tx
    .$extendTables<LogTables>()
    .selectFrom('records')
    .select('sequence')
    .where('kind', '=', modelReplyCodec.kind)
    .where('sequence', 'in', sequences)
    .where(sql`json_extract(payload, '$.isKept')`, '=', 1)
    .execute();

  return new Set(rows.map((row) => row.sequence));
}
