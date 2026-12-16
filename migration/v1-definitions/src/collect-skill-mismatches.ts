import type { Mismatch } from '@heynixie/v1-import/extension';
import type { ImportedSkill } from './types.ts';

export interface StagedSkillRow {
  readonly name: string;
  readonly version: string;
  readonly state: string;
}

// Each imported skill must read back in the staged store with its v1 version and state, and the
// store must hold no written skill the plan did not import.
export function collectSkillMismatches(
  skills: readonly ImportedSkill[],
  staged: readonly StagedSkillRow[],
): readonly Mismatch[] {
  const rows = new Map(staged.map((row) => [row.name, row]));
  const planned = new Set(skills.map((skill) => skill.name));

  const missing = skills.flatMap((skill) => {
    const row = rows.get(skill.name);
    const state = skill.retiredAtMs === null ? 'active' : 'retired';

    if (row?.version === skill.version && row.state === state) {
      return [];
    }

    return [
      {
        what: `skill ${skill.name}`,
        detail: `expected version ${skill.version} ${state}, found ${row === undefined ? 'no row' : `version ${row.version} ${row.state}`}`,
      },
    ];
  });

  const extra = staged
    .filter((row) => !planned.has(row.name))
    .map((row) => ({
      what: `skill ${row.name}`,
      detail: 'the staged store holds a skill v1 did not write',
    }));

  return [...missing, ...extra];
}
