import type { OpenedSkill } from '../types.ts';
import { buildMockListedSkill } from './build-mock-listed-skill.ts';

// A skill of yours as skills.open answers it, at its first version.
export function buildMockOpenedSkill(overrides: Partial<OpenedSkill> = {}): OpenedSkill {
  return {
    ...buildMockListedSkill(),
    contents: [{ path: 'SKILL.md', text: 'Check the wind.' }],
    before: [],
    yours: null,
    history: [
      {
        changeID: 'change-1',
        kind: 'write',
        version: 1,
        atMs: 1_800_000_000_000,
        actorID: 'actor-you',
      },
    ],
    ...overrides,
  };
}
