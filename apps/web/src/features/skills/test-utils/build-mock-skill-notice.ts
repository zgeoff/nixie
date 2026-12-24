import type { SkillNotice } from '../types.ts';

// A new version of a skill that a rule let the assistant save, as skills.notices answers it.
export function buildMockSkillNotice(overrides: Partial<SkillNotice> = {}): SkillNotice {
  return {
    changeID: 'change-2',
    actionID: 'action-2',
    skillID: 'skill-kites',
    name: 'kites',
    atMs: 1_800_000_000_000,
    version: '9c1f02ab41d0e5b7',
    number: 2,
    isNew: false,
    hasYours: false,
    undo: 'available',
    ...overrides,
  };
}
