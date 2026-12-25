import type { ListedSkill } from '../types.ts';

// A skill as the gate and the catalog see it. The item ID is the skill's name, and the rest takes
// the values of an active skill of the user's.
export function buildMockListedSkill(
  skill: Pick<ListedSkill, 'name'> & Partial<ListedSkill>,
): ListedSkill {
  return {
    item: { type: 'skills.skill', id: skill.name },
    layer: 'yours',
    state: 'active',
    number: 1,
    description: 'Plans a bed.',
    version: `v-${skill.name}`,
    coveredTools: [],
    body: 'Water.',
    files: [],
    isOn: true,
    isUserWorded: false,
    isRetiredByYou: false,
    ...skill,
  };
}
