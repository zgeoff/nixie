import { isNameRefused } from '../lists/is-name-refused.ts';
import { pickInForce } from '../lists/pick-in-force.ts';
import type { RetireRefusal } from '../schema/constants.ts';
import type { ListedSkill, RetirementRequest, SkillAsker } from '../types.ts';

export type RetirementStep =
  | { readonly kind: 'change'; readonly skill: ListedSkill }
  | { readonly kind: 'refused'; readonly refusal: RetireRefusal };

// The skill to retire or restore. The user retires the skill in force and restores a retired one while
// none is in force. The assistant reaches only what is its own, in its words and by its choice.
export function pickRetirementStep(
  skills: readonly ListedSkill[],
  asker: SkillAsker,
  request: RetirementRequest,
): RetirementStep {
  if (isNameRefused(skills, asker, request.name)) {
    return { kind: 'refused', refusal: { kind: 'not-listed', skill: request.name } };
  }

  const named = skills.filter((skill) => skill.name === request.name);
  const picked = request.retired ? pickRetired(named, asker) : pickRestored(named, asker);

  return typeof picked === 'string'
    ? { kind: 'refused', refusal: { kind: 'refused', reason: picked } }
    : { kind: 'change', skill: picked };
}

function pickRetired(named: readonly ListedSkill[], asker: SkillAsker): ListedSkill | string {
  const [current] = pickInForce(named);

  if (current === undefined) {
    return 'No skill in force has that name.';
  }

  if (asker.isYou) {
    return current;
  }

  if (current.layer === 'yours') {
    return 'You can only retire an active skill you wrote yourself.';
  }

  return current.isUserWorded
    ? "You can't retire this skill, because some of its words aren't yours."
    : current;
}

function pickRestored(named: readonly ListedSkill[], asker: SkillAsker): ListedSkill | string {
  const isNameFree = pickInForce(named).length === 0;

  if (asker.isYou) {
    const retired =
      named.find((skill) => skill.layer === 'yours') ??
      named.find((skill) => skill.layer === 'assistant');

    return retired !== undefined && isNameFree
      ? retired
      : 'You can only restore a retired skill, and only while its name is free.';
  }

  const own = named.find((skill) => skill.layer === 'assistant');

  if (own === undefined || !isNameFree) {
    return 'You can only restore a skill you retired, and only while its name is free.';
  }

  return own.isRetiredByYou
    ? "You can't restore this skill, because you aren't the one who retired it."
    : own;
}
