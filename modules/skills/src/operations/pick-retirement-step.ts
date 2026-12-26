import { isNameRefused } from '../lists/is-name-refused.ts';
import { pickInForce } from '../lists/pick-in-force.ts';
import type { RetireRefusal } from '../schema/constants.ts';
import type { AnySkill, ListedSkill, RetirementRequest, SkillAsker, SkillLayer } from '../types.ts';
import { INCLUDED_PROBLEM } from './constants.ts';

export type RetirementStep =
  | { readonly kind: 'change'; readonly skill: ListedSkill }
  | { readonly kind: 'refused'; readonly refusal: RetireRefusal };

// The skill to retire or restore. The user retires the skill in force, and restores a retired one of
// either layer, their own first. The assistant reaches only what is its own, in its words and by its
// choice.
export function pickRetirementStep(
  skills: readonly AnySkill[],
  asker: SkillAsker,
  request: RetirementRequest,
): RetirementStep {
  const named = skills.filter((skill) => skill.name === request.name);

  if (named.some((skill) => skill.layer === 'included')) {
    return { kind: 'refused', refusal: { kind: 'refused', reason: INCLUDED_PROBLEM } };
  }

  const written = named.filter((skill) => skill.layer !== 'included');

  if (isNameRefused(written, asker, request.name)) {
    return { kind: 'refused', refusal: { kind: 'not-listed', skill: request.name } };
  }

  const picked = request.retired ? pickRetired(written, asker) : pickRestored(written, asker);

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

  if (named.some((skill) => skill.layer === 'yours' && skill.state === 'active')) {
    return "You can't retire this skill, because it stands in for one you didn't write.";
  }

  return current.isUserWorded
    ? "You can't retire this skill, because some of its words aren't yours."
    : current;
}

function pickRestored(named: readonly ListedSkill[], asker: SkillAsker): ListedSkill | string {
  if (asker.isYou) {
    return (
      findRestorable(named, 'yours') ??
      findRestorable(named, 'assistant') ??
      'You can only restore a retired skill, and only while no other skill of yours has its name.'
    );
  }

  const own = findRestorable(named, 'assistant');

  if (own === undefined || pickInForce(named).length > 0) {
    return 'You can only restore a skill you retired, and only while its name is free.';
  }

  return own.isRetiredByYou
    ? "You can't restore this skill, because you aren't the one who retired it."
    : own;
}

// The retired skill of the layer, while no active one of the layer has the name.
function findRestorable(named: readonly ListedSkill[], layer: SkillLayer): ListedSkill | undefined {
  const inLayer = named.filter((skill) => skill.layer === layer);

  return inLayer.some((skill) => skill.state === 'active') ? undefined : inLayer.at(-1);
}
