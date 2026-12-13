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

  if (row === undefined) {
    return null;
  }

  const tables = db.$extendTables<DefinitionsTables>();

  // Follow replacements back to the last retirement or adoption. A later edit must not
  // erase the fact that the user supplied the instructions in an earlier approval.
  const approvals = await tables
    .selectFrom('written_skills')
    .select('approval_id')
    .where('name', '=', name)
    .where(
      sql`rowid`,
      '>',
      tables
        .selectFrom('written_skills')
        .select(sql`coalesce(max(rowid), 0)`.as('last'))
        .where('name', '=', name)
        .where('state', 'in', ['retired', 'adopted']),
    )
    .execute();

  return {
    approvalIDs: approvals.map((entry) => entry.approval_id),
    approvalID: row.approval_id,
    writeID: row.proposal_id,
    skillHash: row.skill_hash,
    state: row.state,
    hasSource: row.base_hash !== null || row.definitions_hash !== null,
  };
}
