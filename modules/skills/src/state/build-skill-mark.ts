import type { ListedSkill } from '../types.ts';

// The mark that says the model holds one version of a skill's instructions. The loop keeps marks in
// the clear, so a mark holds the item's ID and version number, never the skill's words.
export function buildSkillMark(skill: ListedSkill): string {
  return `skills:${skill.item.id}@${String(skill.number)}`;
}
