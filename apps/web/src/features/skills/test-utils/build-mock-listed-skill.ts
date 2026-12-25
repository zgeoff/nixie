import type { ListedSkill } from '../types.ts';

// A skill of yours as skills.list answers it.
export function buildMockListedSkill(overrides: Partial<ListedSkill> = {}): ListedSkill {
  return {
    skillID: 'skill-kites',
    name: 'kites',
    layer: 'yours',
    state: 'in-force',
    isOn: true,
    description: 'Picks a kite for the wind.',
    version: '9c1f02ab41d0e5b7',
    number: 1,
    coveredTools: [],
    files: [],
    ...overrides,
  };
}
