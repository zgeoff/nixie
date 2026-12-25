import { pickInForce } from '../lists/pick-in-force.ts';
import type { SkillNotice } from '../schema/constants.ts';
import type { ListedSkill, SkillChange, SkillWithChanges, SkillsOptions } from '../types.ts';

// Each write, edit and restore by the assistant that no card asked about, newest first. You saw the
// words of the others on their cards.
export function collectNotices(
  entries: readonly SkillWithChanges[],
  isOwner: SkillsOptions['isOwner'],
  limit: number,
): SkillNotice[] {
  const skills = entries.map((entry) => entry.skill);

  const inForce = new Set(pickInForce(skills).map((skill) => skill.item.id));

  return entries
    .flatMap((entry) => {
      const skill = entry.skill;
      const hasYours = hasYoursBehind(skills, skill);
      const currentNumber = inForce.has(skill.item.id) ? skill.number : null;

      return collectShown(entry.changes)
        .filter((change) => !isOwner({ id: change.actorID }))
        .map((change) => ({
          seq: change.seq,
          notice: {
            changeID: change.changeID,
            actionID: change.actionID,
            skillID: skill.item.id,
            name: skill.name,
            atMs: change.atMs,
            version: change.version,
            number: change.number,
            isNew: change.isNew,
            hasYours,
            isInForce: change.number === currentNumber,
          },
        }));
    })
    .toSorted((left, right) => right.seq - left.seq)
    .slice(0, limit)
    .map((entry) => entry.notice);
}

function hasYoursBehind(skills: readonly ListedSkill[], skill: ListedSkill): boolean {
  return (
    skill.layer === 'assistant' &&
    skills.some(
      (other) => other.layer === 'yours' && other.state === 'active' && other.name === skill.name,
    )
  );
}

type ShownChange = SkillChange & { readonly actionID: string };

// The changes that put a version in force with no card. A write under a retired name restores the skill
// and then edits it, so the two give one.
function collectShown(changes: readonly SkillChange[]): readonly ShownChange[] {
  const edits = new Set(
    changes.filter((change) => change.kind === 'edit').map((change) => change.actionID),
  );

  return changes.flatMap((change) => {
    const actionID = change.actionID;
    const isSaid = change.kind === 'restore' && edits.has(actionID);

    return actionID === null || change.isAsked || change.kind === 'retire' || isSaid
      ? []
      : [{ ...change, actionID }];
  });
}
