import { sql } from 'kysely';
import type { Kysely } from 'kysely';
import type { DefinitionsTables } from '../types';

export async function readLatestWrittenSkill(db: Kysely<unknown>, name: string) {
  const row = await db
    .$extendTables<DefinitionsTables>()
    .selectFrom('written_skills')
    .select(['approval_id', 'proposal_id', 'skill_hash', 'state', 'base_hash', 'definitions_hash'])
    .where('name', '=', name)
    .orderBy(sql`rowid`, 'desc')
    .executeTakeFirst();

  return row === undefined
    ? null
    : {
        approvalID: row.approval_id,
        writeID: row.proposal_id,
        skillHash: row.skill_hash,
        state: row.state,
        hasSource: row.base_hash !== null || row.definitions_hash !== null,
      };
}
