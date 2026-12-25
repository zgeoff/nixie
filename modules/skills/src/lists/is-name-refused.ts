import type { ListedSkill, SkillAsker } from '../types.ts';
import { isListed } from './is-listed.ts';

// Whether the name is a skill's that the asker doesn't have, in force or retired. A name that no skill
// has is free for anyone to write under.
export function isNameRefused(
  skills: readonly ListedSkill[],
  asker: SkillAsker,
  name: string,
): boolean {
  const named = skills.filter((skill) => skill.name === name);

  return !asker.isYou && named.length > 0 && !named.some((skill) => isListed(asker.listed, skill));
}
