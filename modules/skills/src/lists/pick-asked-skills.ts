import type { ListedSkill, SkillAsker } from '../types.ts';
import { isListed } from './is-listed.ts';
import { pickInForce } from './pick-in-force.ts';

// The skills in force that the asker may name, in name order.
export function pickAskedSkills(
  skills: readonly ListedSkill[],
  asker: SkillAsker,
): readonly ListedSkill[] {
  return pickInForce(skills).filter((skill) => asker.isYou || isListed(asker.listed, skill));
}
