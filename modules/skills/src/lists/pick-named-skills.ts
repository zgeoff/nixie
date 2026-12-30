import type { AnySkill, NamedSkills, SkillAsker } from '../types.ts';
import { pickAskedSkills } from './pick-asked-skills.ts';

// Checks the names that the asker gives something else, such as an agent. The assistant can give only a
// skill that is on, even when its own list reaches one that is off.
export function pickNamedSkills(
  skills: readonly AnySkill[],
  asker: SkillAsker,
  names: readonly string[],
): NamedSkills {
  const givable = pickAskedSkills(skills, asker)
    .filter((skill) => asker.isYou || skill.isOn)
    .map((skill) => skill.name);

  const unknown = [...new Set(names)].filter((name) => !givable.includes(name));

  return unknown.length === 0 ? { kind: 'found' } : { kind: 'unknown', unknown, skills: givable };
}
