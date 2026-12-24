import type { WriteTx } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { SKILL_SUBJECT_TYPE } from '../constants.ts';
import type { RetireOutput } from '../schema/constants.ts';
import type { SkillVersions, SkillsScope } from '../state/create-skill-versions.ts';
import type { ListedSkill, RetirementRequest } from '../types.ts';

// Retires or restores a skill that its asker may.
export async function writeSkillRetirement(
  tx: WriteTx<SkillsScope>,
  versions: SkillVersions,
  skill: ListedSkill,
  request: RetirementRequest,
): Promise<RetireOutput> {
  const changed = request.retired
    ? await versions.retire(tx, skill.item, skill.number)
    : await versions.restore(tx, skill.item, skill.number);

  invariant(
    changed.kind === 'applied',
    `the skill ${request.name} did not change: ${changed.kind}`,
  );

  await tx.withdrawQuestions({ type: SKILL_SUBJECT_TYPE, id: request.name });

  return { kind: request.retired ? 'retired' : 'restored', name: request.name };
}
