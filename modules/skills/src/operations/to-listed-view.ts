import { pickInForce } from '../lists/pick-in-force.ts';
import type { ListedSkillView } from '../schema/constants.ts';
import type { AnySkill } from '../types.ts';

// A skill as your page shows it. skills holds every skill, so the view can say which one is in force.
export function toListedView(skills: readonly AnySkill[], skill: AnySkill): ListedSkillView {
  return {
    skillID: skill.item?.id ?? null,
    name: skill.name,
    layer: skill.layer,
    state: pickState(skills, skill),
    isOn: skill.isOn,
    description: skill.description,
    version: skill.version,
    number: skill.layer === 'included' ? null : skill.number,
    coveredTools: [...skill.coveredTools],
    files: [...skill.files],
  };
}

function pickState(skills: readonly AnySkill[], skill: AnySkill): ListedSkillView['state'] {
  if (skill.state === 'retired') {
    return 'retired';
  }

  if (skill.layer === 'included') {
    return 'in-force';
  }

  return pickInForce(skills).some((entry) => entry.item?.id === skill.item.id)
    ? 'in-force'
    : 'stood-in-for';
}
