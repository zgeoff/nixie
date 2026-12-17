import type { ListedSkill, RetirementRequest, SkillLayer } from '../types.ts';

export type RetirementStep =
  | { readonly kind: 'change'; readonly skill: ListedSkill }
  | { readonly kind: 'refused'; readonly reason: string };

// v1's rule: the assistant retires only an active skill it wrote, and restores only one it retired
// while no skill of the owner's holds the name. The owner retires and restores the owner's own.
export function pickRetirementStep(
  skills: readonly ListedSkill[],
  layer: SkillLayer,
  request: RetirementRequest,
): RetirementStep {
  const own = skills.find((skill) => skill.layer === layer && skill.name === request.name);

  const isNameFree =
    layer === 'owner' ||
    !skills.some(
      (skill) => skill.layer === 'owner' && skill.state === 'active' && skill.name === request.name,
    );

  const isAllowed = request.retired
    ? own?.state === 'active'
    : own?.state === 'retired' && isNameFree;

  if (own === undefined || !isAllowed) {
    return {
      kind: 'refused',
      reason: request.retired
        ? 'You can only retire an active skill you wrote yourself.'
        : 'You can only restore a skill you retired, and only while its name is free.',
    };
  }

  return { kind: 'change', skill: own };
}
