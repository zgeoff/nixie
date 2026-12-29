import { isListed } from '../lists/is-listed.ts';
import type { RetireRefusal } from '../schema/constants.ts';
import type { AnySkill, ListedSkill, RetirementRequest, SkillAsker } from '../types.ts';
import { INCLUDED_PROBLEM } from './constants.ts';

export type RetirementStep =
  | { readonly kind: 'change'; readonly skill: ListedSkill }
  | { readonly kind: 'refused'; readonly refusal: RetireRefusal };

export function pickRetirementStep(
  skills: readonly AnySkill[],
  asker: SkillAsker,
  request: RetirementRequest,
): RetirementStep {
  const skill = skills.find((entry) => entry.name === request.name);

  if (skill?.item === null) {
    return { kind: 'refused', refusal: { kind: 'refused', reason: INCLUDED_PROBLEM } };
  }

  if (skill === undefined || (!asker.isYou && !isListed(asker.listed, skill))) {
    return { kind: 'refused', refusal: { kind: 'not-listed', skill: request.name } };
  }

  if (request.retired === (skill.state === 'retired')) {
    const reason = request.retired ? 'The skill is already retired.' : 'The skill is in force.';

    return { kind: 'refused', refusal: { kind: 'refused', reason } };
  }

  return { kind: 'change', skill };
}
