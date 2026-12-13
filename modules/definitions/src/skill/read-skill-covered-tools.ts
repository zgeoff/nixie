import type { Kysely } from 'kysely';
import { sql } from 'kysely';
import { z } from 'zod';
import type { DefinitionsTables } from '../types';
import { parseCoveredTools } from './parse-covered-tools';
import { storedSkillFrontmatterSchema } from './stored-skill-frontmatter-schema';

// The tools each stored version covers, by skill hash, read without the version's other files. A
// hash with no stored version is missing from the map.
export async function readSkillCoveredTools(
  db: Kysely<unknown>,
  skillHashes: readonly string[],
): Promise<ReadonlyMap<string, readonly string[]>> {
  if (skillHashes.length === 0) {
    return new Map();
  }

  const rows = await db
    .$extendTables<DefinitionsTables>()
    .selectFrom('skill_versions')
    .select(['skill_hash', 'frontmatter'])
    .where('skill_hash', 'in', [...new Set(skillHashes)])
    .execute();

  const covered = new Map<string, readonly string[]>();

  const legacy: string[] = [];

  for (const row of rows) {
    const stored = storedSkillFrontmatterSchema.parse(JSON.parse(row.frontmatter));

    if (stored.coveredTools === undefined) {
      legacy.push(row.skill_hash);
    } else {
      covered.set(row.skill_hash, stored.coveredTools);
    }
  }

  if (legacy.length === 0) {
    return covered;
  }

  const instructionsSchema = z.string().nullable();

  const instructions = await db
    .$extendTables<DefinitionsTables>()
    .selectFrom('skill_versions')
    .select(['skill_hash', sql`json_extract(files, '$."SKILL.md"')`.as('text')])
    .where('skill_hash', 'in', legacy)
    .execute();

  for (const row of instructions) {
    covered.set(row.skill_hash, parseCoveredTools(instructionsSchema.parse(row.text)));
  }

  return covered;
}
