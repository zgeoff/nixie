import type { LogTables } from '@heynixie/log/records';
import { parseJSONObject } from '@heynixie/log/records';
import type { Kysely } from 'kysely';
import { sql } from 'kysely';
import { taskRulesAnsweredCodec } from './task-rules-answered-codec';

export type TaskRulesAnswer = ReturnType<typeof taskRulesAnsweredCodec.decode> & {
  readonly sequence: number;
};

// The approvals of a task's rule changes, oldest first.
export async function readTaskRulesAnswers(
  db: Kysely<unknown>,
  taskID: string,
): Promise<readonly TaskRulesAnswer[]> {
  const rows = await db
    .$extendTables<LogTables>()
    .selectFrom('records')
    .select(['sequence', 'payload'])
    .where('kind', '=', taskRulesAnsweredCodec.kind)
    .where(sql`json_extract(payload, '$.taskID')`, '=', taskID)
    .orderBy('sequence')
    .execute();

  return rows.map((row) =>
    Object.assign(taskRulesAnsweredCodec.decode(parseJSONObject(row.payload)), {
      sequence: row.sequence,
    }),
  );
}
