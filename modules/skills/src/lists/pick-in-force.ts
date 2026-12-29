import type { AnySkill } from '../types.ts';

// Active skills, in name order.
export function pickInForce<Skill extends AnySkill>(skills: readonly Skill[]): readonly Skill[] {
  return skills
    .filter((skill) => skill.state === 'active')
    .toSorted((left, right) => (left.name < right.name ? -1 : 1));
}
