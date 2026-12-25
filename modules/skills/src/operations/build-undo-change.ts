import { done, refuse } from '@heynixie/kernel';
import type { ApplyTx, NoIntent } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import { SKILL_SUBJECT_TYPE } from '../constants.ts';
import type { SkillsKit } from '../define-skills-kit.ts';
import { undoInputSchema, undoOutputSchema, undoRefusalSchema } from '../schema/constants.ts';
import type { UndoOutput, UndoRefusal } from '../schema/constants.ts';
import type { SkillBodyClear } from '../schema/skill-body-clear-schema.ts';
import type { SkillsScope } from '../state/create-skill-versions.ts';
import type { SkillWithChanges, SkillsParts } from '../types.ts';
import { toChangeImpact } from './to-change-impact.ts';

// Takes back the latest change of a skill, and only that one, so the good versions before it stay.

export function buildUndoChange(kit: SkillsKit, parts: SkillsParts) {
  const findChanged = (changeID: string) =>
    parts.held
      .listWithChanges()
      .find((entry) => entry.changes.some((change) => change.changeID === changeID));

  return kit.operation({
    description:
      'Undoes the latest change of a skill, and returns whether the skill is in force. An undo of a new skill retires it, of an edit puts back the version before, and of a retirement brings the skill back.',
    input: undoInputSchema,
    output: undoOutputSchema,
    refusal: undoRefusalSchema,
    describeRefusal,
    check: (input) =>
      findChanged(input.changeID) === undefined ? refuse({ kind: 'not-found' }) : undefined,
    impact: (input) => {
      const skill = findChanged(input.changeID)?.skill;
      const skills = parts.held.list();

      return toChangeImpact({
        name: skill?.name ?? input.changeID,
        named: skills.filter((entry) => entry.name === skill?.name),
        undoable: true,
      });
    },
    describe: (input) => {
      const name = findChanged(input.changeID)?.skill.name;

      return {
        sentence:
          name === undefined
            ? 'Undo a change of a skill that is gone'
            : `Undo the last change of the skill ${name}`,
        fields: [],
      };
    },
    apply: async (tx, input) => {
      const found = findChanged(input.changeID);

      if (found === undefined) {
        return refuse({ kind: 'not-found' });
      }

      const undone = await writeUndo(tx, parts, found, input.changeID);

      return undone;
    },
    sources: () => [],
  });
}

function describeRefusal(refusal: UndoRefusal): string {
  return match(refusal)
    .with({ kind: 'not-found' }, () => 'That change is gone, so nothing was undone.')
    .with(
      { kind: 'changed-since' },
      () => 'The skill changed after that, so nothing was undone. Undo the latest change first.',
    )
    .with(
      { kind: 'version-forgotten' },
      () => 'The version before that change was forgotten, so nothing was undone.',
    )
    .exhaustive();
}

async function writeUndo(
  tx: ApplyTx<SkillsScope, NoIntent>,
  parts: SkillsParts,
  found: SkillWithChanges,
  changeID: string,
) {
  const versions = parts.versions;
  const change = found.changes.find((entry) => entry.changeID === changeID);

  // An undo writes no words, so it never makes the assistant's skill yours.
  const clear: SkillBodyClear = {
    actionID: tx.action.id,
    isUserWorded: false,
    isAsked: false,
    isRevival: false,
    follows: null,
  };

  const options = change?.kind === 'edit' ? { clear } : {};

  const undone = await versions.undo(tx, changeID, options);

  if (undone.kind === 'missing') {
    return refuse<UndoRefusal>({ kind: 'not-found' });
  }

  if (undone.kind === 'stale') {
    return refuse<UndoRefusal>({ kind: 'changed-since' });
  }

  if (undone.kind === 'refused') {
    return refuse<UndoRefusal>({ kind: 'version-forgotten' });
  }

  invariant(undone.kind !== 'damaged', `the skill ${found.skill.name} would not open`);

  // The old words of a skill that was retired must not come back into force with them.
  const isRetiredAgain = undone.kind === 'applied' && change?.written?.isRevival === true;

  if (isRetiredAgain) {
    const retired = await versions.retire(tx, found.skill.item, undone.item.version);

    invariant(retired.kind === 'applied', `the skill ${found.skill.name} did not retire`);
  }

  await tx.withdrawQuestions({ type: SKILL_SUBJECT_TYPE, id: found.skill.name });

  const state = isRetiredAgain || undone.item.state === 'retired' ? 'retired' : 'in-force';

  return done<UndoOutput>({ state });
}
