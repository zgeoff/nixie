import type { WriteTx } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { SKILL_SUBJECT_TYPE } from '../constants.ts';
import type { WriteOutput } from '../schema/constants.ts';
import type { SkillVersions, SkillsScope } from '../state/create-skill-versions.ts';
import type { ListedSkill } from '../types.ts';
import type { SkillWriteStep } from './pick-skill-write.ts';

// Writes a skill's whole set of files as a new version of the writer's layer.
export async function writeSkill(
  tx: WriteTx<SkillsScope>,
  versions: SkillVersions,
  step: Extract<SkillWriteStep, { kind: 'write' }>,
): Promise<WriteOutput> {
  const name = step.write.name;
  const version = step.version;
  const body = { name, files: { ...step.write.files } };
  const target = step.target;

  if (target === null) {
    const written = await versions.write(tx, body);

    invariant(written.kind === 'applied', `a new skill was not written: ${written.kind}`);

    await tx.withdrawQuestions({ type: SKILL_SUBJECT_TYPE, id: name });

    return { kind: 'applied', name, version };
  }

  const base = await writeRestoredBase(tx, versions, target);
  const edited = await versions.edit(tx, target.item, { base, body });

  invariant(
    edited.kind === 'applied' || edited.kind === 'unchanged',
    `the skill ${name} was not edited: ${edited.kind}`,
  );

  await tx.withdrawQuestions({ type: SKILL_SUBJECT_TYPE, id: name });

  return { kind: 'applied', name, version };
}

// A retired skill of the writer's layer comes back when the writer writes its name again.
async function writeRestoredBase(
  tx: WriteTx<SkillsScope>,
  versions: SkillVersions,
  target: ListedSkill,
): Promise<number> {
  if (target.state === 'active') {
    return target.number;
  }

  const restored = await versions.restore(tx, target.item, target.number);

  invariant(restored.kind === 'applied', `the skill ${target.name} was not restored`);

  return restored.item.version;
}
