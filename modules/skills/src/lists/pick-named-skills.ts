import type { ListedSkill, NamedSkills, SkillAsker } from '../types.ts';
import { pickAskedSkills } from './pick-asked-skills.ts';

// Checks the names that the asker gives something else, such as a task. The assistant can give only a
// skill that is on, even when its own list reaches one that is off.
export function pickNamedSkills(
  skills: readonly ListedSkill[],
  asker: SkillAsker,
  names: readonly string[],
): NamedSkills {
  const givable = pickAskedSkills(skills, asker)
    .filter((skill) => asker.isYou || skill.isOn)
    .map((skill) => skill.name);

  const unknown = [...new Set(names)].filter((name) => !givable.includes(name));

  return unknown.length === 0 ? { kind: 'found' } : { kind: 'unknown', unknown, skills: givable };
}
