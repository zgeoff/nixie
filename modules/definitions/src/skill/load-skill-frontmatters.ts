import type { Kysely } from 'kysely';
import type { DefinitionsTables, SkillFrontmatter } from '../types';
import { storedSkillFrontmatterSchema } from './stored-skill-frontmatter-schema';

// Reads the frontmatter of each stored version and leaves its files unread.
export async function loadSkillFrontmatters(
  db: Kysely<unknown>,
  skillHashes: readonly string[],
): Promise<ReadonlyMap<string, SkillFrontmatter>> {
  if (skillHashes.length === 0) {
    return new Map();
  }

  const rows = await db
    .$extendTables<DefinitionsTables>()
    .selectFrom('skill_versions')
    .select(['skill_hash', 'frontmatter'])
    .where('skill_hash', 'in', [...new Set(skillHashes)])
    .execute();

  return new Map(
    rows.map((row) => [
      row.skill_hash,
      storedSkillFrontmatterSchema.parse(JSON.parse(row.frontmatter)),
    ]),
  );
}
