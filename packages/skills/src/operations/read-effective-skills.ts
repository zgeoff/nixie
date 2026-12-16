import type { WriteTx } from '@heynixie/core';
import { resolveCoveredTools } from '../definitions/resolve-covered-tools.ts';
import { readWrittenSkills } from '../state/read-written-skills.ts';
import type { Skill, SkillsOptions } from '../types.ts';

// The conversation's skills: the definitions folder's, with each skill the assistant wrote in
// place of a folder skill of the same name, as v1 overlaid them. A retired skill leaves the list,
// and a folder skill it had replaced comes back.
export function readEffectiveSkills(tx: WriteTx, options: SkillsOptions): readonly Skill[] {
  const written = readWrittenSkills(tx)
    .filter((entry) => entry.state === 'active')
    .map((entry) => resolveCoveredTools(entry.skill, options.tools).skill);

  const names = new Set(written.map((skill) => skill.name));

  return [...options.skills.filter((skill) => !names.has(skill.name)), ...written].toSorted(
    (left, right) => (left.name < right.name ? -1 : 1),
  );
}
