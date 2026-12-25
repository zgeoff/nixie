import type { AnySkill } from '../types.ts';

// The shown item that says the model holds one version of a skill's instructions. The loop keeps shown items in
// the clear, so a shown item holds the item's ID and version number, never the skill's words. A skill
// that a feature brings has neither, so its name and the start of its content hash stand for them.
export function buildShownSkill(skill: AnySkill): string {
  if (skill.layer === 'included') {
    return `skills:${skill.name.replace(':', '-')}-${skill.version.slice(0, 8)}@1`;
  }

  return `skills:${skill.item.id}@${String(skill.number)}`;
}
