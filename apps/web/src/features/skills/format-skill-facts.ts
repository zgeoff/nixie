import { formatVersion } from './format-version.ts';
import type { ListedSkill } from './types.ts';

// Where a skill stands, when that is worth saying, and its version.
export function formatSkillFacts(
  skill: Pick<ListedSkill, 'number' | 'skillID' | 'state' | 'version'>,
): string {
  const version = `Version ${formatVersion(skill)}`;

  if (skill.skillID === null) {
    return `Comes with nixie · ${version}`;
  }

  return skill.state === 'retired' ? `Retired · ${version}` : version;
}
