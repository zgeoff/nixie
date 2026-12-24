import { checkWrittenSkill } from '../definitions/check-written-skill.ts';
import { isNameRefused } from '../lists/is-name-refused.ts';
import { pickInForce } from '../lists/pick-in-force.ts';
import type { WriteRefusal } from '../schema/constants.ts';
import type { SkillBodyClear } from '../schema/skill-body-clear-schema.ts';
import type { ListedSkill, SkillAsker, SkillFile } from '../types.ts';

export interface SkillWrite {
  readonly name: string;

  // the version the write was asked against, or null for a new skill
  readonly base: string | null;
  readonly files: readonly SkillFile[];
}

export type SkillWriteStep =
  | {
      readonly kind: 'write';
      readonly name: string;
      readonly version: string;

      // the text that the checks passed, so nothing else is written
      readonly files: Readonly<Record<string, string>>;

      // the skill that gets the version, or null for a new one
      readonly target: ListedSkill | null;

      // the version of another skill that the target stands in for from now on
      readonly follows: SkillBodyClear['follows'];

      // whether a new skill takes a name that the user switched off
      readonly isNameOff: boolean;
    }
  | { readonly kind: 'refused'; readonly refusal: WriteRefusal };

// Whether the write can still change the skill, and which one it changes. The assistant writes in its
// own layer, and the user changes the skill in force where it is. A call held for the user runs later,
// so a skill that changed in between makes the write stale.
export function pickSkillWrite(
  skills: readonly ListedSkill[],
  asker: SkillAsker,
  write: SkillWrite,
): SkillWriteStep {
  const name = write.name;

  if (isNameRefused(skills, asker, name)) {
    return { kind: 'refused', refusal: { kind: 'not-listed', skill: name } };
  }

  const checked = checkWrittenSkill(name, write.files);

  if (checked.kind === 'refused') {
    return { kind: 'refused', refusal: checked };
  }

  const current = pickInForce(skills).find((skill) => skill.name === name);

  if ((current?.version ?? null) !== write.base) {
    return { kind: 'refused', refusal: { kind: 'stale', name, version: current?.version ?? null } };
  }

  const version = checked.skill.version;

  if (current?.version === version) {
    return { kind: 'refused', refusal: { kind: 'unchanged', name, version } };
  }

  const named = skills.filter((skill) => skill.name === name);
  const target = pickTarget(named, current, asker);

  // This write would only bring the skill back, with no new words for a line in the conversation to
  // show, so it goes through the checks of a restore.
  if (!asker.isYou && target?.state === 'retired' && target.version === version) {
    const next =
      current === undefined
        ? 'Bring it back with skills_restore.'
        : "It can't come back while another skill of that name is in force.";

    return {
      kind: 'refused',
      refusal: {
        kind: 'refused',
        problems: [`A retired version of ${name} holds the same text. ${next}`],
      },
    };
  }

  return {
    kind: 'write',
    name,
    version,
    files: Object.fromEntries(checked.skill.files),
    target,
    follows:
      current === undefined || current.item.id === target?.item.id
        ? null
        : { skillID: current.item.id, number: current.number },
    isNameOff: target === null && named.some((skill) => !skill.isOn),
  };
}

function pickTarget(
  named: readonly ListedSkill[],
  current: ListedSkill | undefined,
  asker: SkillAsker,
): ListedSkill | null {
  if (asker.isYou && current !== undefined) {
    return current;
  }

  const layer = asker.isYou ? 'yours' : 'assistant';

  return named.find((skill) => skill.layer === layer) ?? null;
}
