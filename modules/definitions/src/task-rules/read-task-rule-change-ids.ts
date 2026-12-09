import type { LogTables } from '@heynixie/log/records';
import { parseJSONObject } from '@heynixie/log/records';
import type { Kysely } from 'kysely';
import { taskRulesAnsweredCodec } from './task-rules-answered-codec';
import { taskRulesTakenBackCodec } from './task-rules-taken-back-codec';

// The runtime changes that a job's approval or a take-back of its rules wrote. Each record lists
// every change it wrote, so the set needs no column on the change itself.
export async function readTaskRuleChangeIDs(db: Kysely<unknown>): Promise<ReadonlySet<string>> {
  const rows = await db
    .$extendTables<LogTables>()
    .selectFrom('records')
    .select(['kind', 'payload'])
    .where('kind', 'in', [taskRulesAnsweredCodec.kind, taskRulesTakenBackCodec.kind])
    .execute();

  return new Set(
    rows.flatMap((row) => {
      const payload = parseJSONObject(row.payload);

      const written =
        row.kind === taskRulesAnsweredCodec.kind
          ? taskRulesAnsweredCodec.decode(payload).written
          : taskRulesTakenBackCodec.decode(payload).written;

      return written.map((write) => write.changeID);
    }),
  );
}
