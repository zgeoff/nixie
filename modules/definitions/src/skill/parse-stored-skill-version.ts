import type { SkillVersion } from '../types';
import { parseCoveredTools } from './parse-covered-tools';
import { storedSkillFilesSchema } from './stored-skill-files-schema';
import { storedSkillFrontmatterSchema } from './stored-skill-frontmatter-schema';

export interface StoredSkillVersionRow {
  readonly skill_hash: string;
  readonly name: string;
  readonly frontmatter: string;
  readonly files: string;
}

// A seed never rewrites a row whose hash it holds, so a row stored before skills could cover tools
// reads its covered tools from its own SKILL.md.
export function parseStoredSkillVersion(row: StoredSkillVersionRow): SkillVersion {
  const stored = storedSkillFrontmatterSchema.parse(JSON.parse(row.frontmatter));
  const files = storedSkillFilesSchema.parse(JSON.parse(row.files));

  return {
    name: row.name,
    skillHash: row.skill_hash,
    frontmatter: {
      ...stored,
      coveredTools: stored.coveredTools ?? parseCoveredTools(files.get('SKILL.md') ?? null),
    },
    files,
  };
}
