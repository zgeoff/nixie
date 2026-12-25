import type { AnySkill } from '../types.ts';

// The skill that each name means, in name order: the assistant's active one, or else the user's. A skill
// that a feature brings has its name to itself.
export function pickInForce<Skill extends AnySkill>(skills: readonly Skill[]): readonly Skill[] {
  const active = skills.filter((skill) => skill.state === 'active');
  const written = active.filter((skill) => skill.layer === 'assistant');

  const names = new Set(written.map((skill) => skill.name));

  return [
    ...written,
    ...active.filter((skill) => skill.layer !== 'assistant' && !names.has(skill.name)),
  ].toSorted((left, right) => (left.name < right.name ? -1 : 1));
}
