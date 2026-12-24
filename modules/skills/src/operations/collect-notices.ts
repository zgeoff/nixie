import type { SkillNotice } from '../schema/constants.ts';
import type { ListedSkill, SkillChange, SkillWithChanges, SkillsOptions } from '../types.ts';

// Each version that the assistant wrote and no card asked about, newest first. You saw the words of the

// others on their cards.

export function collectNotices(
  entries: readonly SkillWithChanges[],
  isOwner: SkillsOptions['isOwner'],
  limit: number,
): SkillNotice[] {
  const skills = entries.map((entry) => entry.skill);

  return entries
    .flatMap((entry) =>
      entry.changes.flatMap((change) => {
        const notice = isOwner({ id: change.actorID })
          ? null
          : buildNotice(entry, change, hasYoursBehind(skills, entry.skill));

        return notice === null ? [] : [{ seq: change.seq, notice }];
      }),
    )
    .toSorted((left, right) => right.seq - left.seq)
    .slice(0, limit)
    .map((entry) => entry.notice);
}

function buildNotice(
  entry: SkillWithChanges,
  change: SkillChange,
  hasYours: boolean,
): SkillNotice | null {
  const written = change.written;

  if (change.version === null || written === null || written.actionID === null || written.isAsked) {
    return null;
  }

  return {
    changeID: change.changeID,
    actionID: written.actionID,
    skillID: entry.skill.item.id,
    name: entry.skill.name,
    atMs: change.atMs,
    version: change.version,
    number: change.number,
    isNew: change.kind === 'write' && written.follows === null,
    hasYours,
    undo: pickUndo(entry.changes, change),
  };
}

function pickUndo(changes: readonly SkillChange[], change: SkillChange): SkillNotice['undo'] {
  if (changes.some((later) => later.undoes === change.changeID)) {
    return 'undone';
  }

  return changes.at(-1)?.changeID === change.changeID ? 'available' : 'changed-since';
}

function hasYoursBehind(skills: readonly ListedSkill[], skill: ListedSkill): boolean {
  return (
    skill.layer === 'assistant' &&
    skills.some(
      (other) => other.layer === 'yours' && other.state === 'active' && other.name === skill.name,
    )
  );
}
