import type { ApplyTx, NoIntent } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { SKILL_SUBJECT_TYPE } from '../constants.ts';
import type { WriteOutput } from '../schema/constants.ts';
import type { SkillBodyClear } from '../schema/skill-body-clear-schema.ts';
import type { SkillVersions, SkillsScope } from '../state/create-skill-versions.ts';
import type { ListedSkill } from '../types.ts';
import { buildStateClear } from './build-state-clear.ts';
import type { SkillWriteStep } from './pick-skill-write.ts';
import { writeSwitched } from './write-switched.ts';

// Writes a skill's whole set of files as a new version. A new skill under a name that is switched off
// starts switched off too, in the same commit.
export async function writeSkill(
  tx: ApplyTx<SkillsScope, NoIntent>,
  versions: SkillVersions,
  step: Extract<SkillWriteStep, { kind: 'write' }>,
): Promise<WriteOutput> {
  const name = step.name;
  const body = { name, files: { ...step.files } };
  const target = step.target;
  const action = tx.action;

  const clear: SkillBodyClear = {
    actionID: action.id,
    isUserWorded: action.edits.length > 0,
    isAsked: action.approvedBy !== null,
    isNew: step.isNew,
  };

  if (target === null) {
    const written = await versions.write(tx, body, { clear });

    invariant(written.kind === 'applied', `a new skill was not written: ${written.kind}`);

    if (step.isNameOff) {
      await writeSwitched(tx, { isOn: false, skillIDs: [written.item.item.id] });
    }
  } else {
    const base = await writeRestoredBase(tx, versions, target);
    const edited = await versions.edit(tx, target.item, { base, body }, { clear });

    invariant(
      edited.kind === 'applied' || edited.kind === 'unchanged',
      `the skill ${name} was not edited: ${edited.kind}`,
    );
  }

  await tx.withdrawQuestions({ type: SKILL_SUBJECT_TYPE, id: name });

  return { kind: 'applied', name, version: step.version };
}

// A retired skill comes back when someone writes its name again, also with the text it holds.
async function writeRestoredBase(
  tx: ApplyTx<SkillsScope, NoIntent>,
  versions: SkillVersions,
  target: ListedSkill,
): Promise<number> {
  if (target.state === 'active') {
    return target.number;
  }

  const restored = await versions.restore(tx, target.item, target.number, {
    clear: buildStateClear(tx.action),
  });

  invariant(restored.kind === 'applied', `the skill ${target.name} was not restored`);

  return restored.item.version;
}
