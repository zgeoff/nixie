import type { ListedSkill } from '../types.ts';
import { renderSkillCatalog } from './render-skill-catalog.ts';

// The catalog, then a line for the skills of the thread's own list that are gone, so its report says so
// and never reads as if the model had followed them. The line sits outside the cap, because the cap
// only drops descriptions.
export function renderListedSkillCatalog(
  skills: readonly ListedSkill[],
  missing: readonly string[],
  capTokens: number,
): string | null {
  const catalog = renderSkillCatalog(skills, capTokens);

  if (missing.length === 0) {
    return catalog;
  }

  const line = [
    '<missing-skills>',
    `Your skill list names these skills, but nixie no longer has them, so you can't read them: ${missing.join(', ')}. Say so in your report.`,
    '</missing-skills>',
  ].join('\n');

  return catalog === null ? line : `${catalog}\n\n${line}`;
}
