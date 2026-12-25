import type { ListedSkill, ThreadSkills } from '../types.ts';

// Whether a thread has the skill. A list of its own holds names, so it reaches a skill that is off for
// the others.
export function isListed(listed: ThreadSkills, skill: Pick<ListedSkill, 'name' | 'isOn'>): boolean {
  if (listed === null) {
    return false;
  }

  return listed === 'all' ? skill.isOn : listed.includes(skill.name);
}
