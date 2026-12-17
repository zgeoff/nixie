import type { WriteTx } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import type { RetireOutput } from '../schema/constants.ts';
import type { SkillVersions, SkillsScope } from '../state/create-skill-versions.ts';
import type { ListedSkill, RetirementRequest, SkillLayer } from '../types.ts';
import { pickRetirementStep } from './pick-retirement-step.ts';

export interface SkillRetirementDeps {
  readonly versions: SkillVersions;
  readonly skills: readonly ListedSkill[];
  readonly layer: SkillLayer;
}

// Retires or restores a skill of the asker's own layer, by v1's rule.
export async function writeSkillRetirement(
  tx: WriteTx<SkillsScope>,
  deps: SkillRetirementDeps,
  request: RetirementRequest,
): Promise<RetireOutput> {
  const step = pickRetirementStep(deps.skills, deps.layer, request);

  if (step.kind === 'refused') {
    return step;
  }

  const changed = request.retired
    ? await deps.versions.retire(tx, step.skill.item, step.skill.number)
    : await deps.versions.restore(tx, step.skill.item, step.skill.number);

  invariant(
    changed.kind === 'applied',
    `the skill ${request.name} did not change: ${changed.kind}`,
  );

  return { kind: request.retired ? 'retired' : 'restored', name: request.name };
}
