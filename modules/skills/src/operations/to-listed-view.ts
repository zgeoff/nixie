import type { ListedSkillView } from '../schema/constants.ts';
import type { AnySkill } from '../types.ts';

export function toListedView(skill: AnySkill): ListedSkillView {
  return {
    skillID: skill.item?.id ?? null,
    name: skill.name,
    state: skill.state === 'active' ? 'in-force' : 'retired',
    isOn: skill.isOn,
    description: skill.description,
    version: skill.version,
    number: skill.item === null ? null : skill.number,
    coveredTools: [...skill.coveredTools],
    files: [...skill.files],
  };
}
