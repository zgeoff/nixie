import { pickInForce } from '../lists/pick-in-force.ts';
import type { ListedSkillView } from '../schema/constants.ts';
import type { ListedSkill } from '../types.ts';

// A skill as your page shows it. skills holds every skill, so the view can say which one is in force.
export function toListedView(skills: readonly ListedSkill[], skill: ListedSkill): ListedSkillView {
  return {
    skillID: skill.item.id,
    name: skill.name,
    layer: skill.layer,
    state: pickState(skills, skill),
    isOn: skill.isOn,
    description: skill.description,
    version: skill.version,
    number: skill.number,
    coveredTools: [...skill.coveredTools],
    files: [...skill.files],
  };
}

function pickState(skills: readonly ListedSkill[], skill: ListedSkill): ListedSkillView['state'] {
  if (skill.state === 'retired') {
    return 'retired';
  }

  return pickInForce(skills).some((entry) => entry.item.id === skill.item.id)
    ? 'in-force'
    : 'stood-in-for';
}
