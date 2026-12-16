import type { WriteTx } from '@heynixie/core';
import { SKILL_SUBJECT_TYPE } from '../constants.ts';
import { readWrittenSkills } from '../state/read-written-skills.ts';
import type { SkillsOptions, SkillsRetireOutput } from '../types.ts';

// v1's rule: the assistant retires only an active skill it wrote, and restores only one it retired
// while no folder skill holds the name.
export function writeSkillRetirement(
  tx: WriteTx,
  options: SkillsOptions,
  name: string,
  retired: boolean,
): SkillsRetireOutput {
  const written = readWrittenSkills(tx).find((entry) => entry.skill.name === name);
  const isNameFree = !options.skills.some((skill) => skill.name === name);

  const allowed = retired
    ? written?.state === 'active'
    : written?.state === 'retired' && isNameFree;

  if (!allowed) {
    return {
      kind: 'refused',
      reason: retired
        ? 'You can only retire an active skill you wrote yourself.'
        : 'You can only restore a skill you retired, and only while its name is free.',
    };
  }

  tx.append({
    kind: 'skills.retired',
    subject: { type: SKILL_SUBJECT_TYPE, id: name },
    payload: { retired },
  });

  return { kind: retired ? 'retired' : 'restored', name };
}
