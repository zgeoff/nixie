import type { ListedSkill } from '../types.ts';

// The shown item that says the model holds one version of a skill's instructions. The loop keeps shown items in
// the clear, so a shown item holds the item's ID and version number, never the skill's words.
export function buildShownSkill(skill: ListedSkill): string {
  return `skills:${skill.item.id}@${String(skill.number)}`;
}
