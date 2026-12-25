import type { AnySkill, SkillAsker } from '../types.ts';
import { isListed } from './is-listed.ts';
import { pickInForce } from './pick-in-force.ts';

// The skills in force that the asker may name, in name order.
export function pickAskedSkills<Skill extends AnySkill>(
  skills: readonly Skill[],
  asker: SkillAsker,
): readonly Skill[] {
  return pickInForce(skills).filter((skill) => asker.isYou || isListed(asker.listed, skill));
}
