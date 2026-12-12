import type { Kysely } from 'kysely';
import { readDefinitionsInForce } from '../definition/read-definitions-in-force';
import type { DefinitionsTables } from '../types';
import type { DefinitionsSkillRef } from '../utils/build-skill-overlay';

// The version of the skill that the definitions repo puts in force, leaving out a skill nixie wrote.
export async function readDefinitionsSkillRef(
  db: Kysely<unknown>,
  name: string,
): Promise<DefinitionsSkillRef | null> {
  const inForce = await readDefinitionsInForce(db);

  if (inForce === null) {
    return null;
  }

  const row = await db
    .$extendTables<DefinitionsTables>()
    .selectFrom('snapshot_skills')
    .select(['skill_hash', 'origin'])
    .where('snapshot_hash', '=', inForce.snapshotHash)
    .where('name', '=', name)
    .where('approval_id', 'is', null)
    .executeTakeFirst();

  return row === undefined ? null : { name, skillHash: row.skill_hash, origin: row.origin };
}
