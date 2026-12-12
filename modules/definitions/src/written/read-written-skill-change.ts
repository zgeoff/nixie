import type { Kysely } from 'kysely';
import invariant from 'tiny-invariant';
import { loadSkillVersions } from '../skill/load-skill-versions';
import type { DefinitionsTables } from '../types';
import type { SkillFileChange } from './collect-skill-file-changes';
import { collectSkillFileChanges } from './collect-skill-file-changes';

export interface WrittenSkillChange {
  readonly name: string;

  // true while the skill nixie wrote is the one in force, so an undo can still take it back
  readonly isInForce: boolean;

  // true when the definitions repo holds a skill of this name, which an undo puts back; an undo of
  // any other written skill leaves no skill of this name
  readonly isInRepo: boolean;

  // the files that differ from the version that the definitions repo holds, which an undo restores;
  // every file shows as added when the repo holds no skill of this name
  readonly files: readonly SkillFileChange[];
}

export async function readWrittenSkillChange(
  db: Kysely<unknown>,
  approvalID: string,
): Promise<WrittenSkillChange | null> {
  const row = await db
    .$extendTables<DefinitionsTables>()
    .selectFrom('written_skills')
    .select(['name', 'skill_hash', 'state', 'definitions_hash'])
    .where('approval_id', '=', approvalID)
    .executeTakeFirst();

  if (row === undefined) {
    return null;
  }

  const hashes =
    row.definitions_hash === null ? [row.skill_hash] : [row.skill_hash, row.definitions_hash];

  const versions = await loadSkillVersions(db, hashes);

  const written = versions.get(row.skill_hash);

  invariant(written, 'a written skill keeps the version it put in force');

  const before =
    row.definitions_hash === null ? null : (versions.get(row.definitions_hash)?.files ?? null);

  return {
    name: row.name,
    isInForce: row.state === 'in_force',
    isInRepo: row.definitions_hash !== null,
    files: collectSkillFileChanges(before, written.files),
  };
}
