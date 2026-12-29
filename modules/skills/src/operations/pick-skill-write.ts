import { checkWrittenSkill } from '../definitions/check-written-skill.ts';
import { isNameRefused } from '../lists/is-name-refused.ts';
import type { WriteRefusal } from '../schema/constants.ts';
import type { ListedSkill, SkillAsker, SkillFile } from '../types.ts';

export interface SkillWrite {
  readonly name: string;

  // the version the write replaces, or null for a new skill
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

      // whether no skill has the name yet
      readonly isNew: boolean;
    }
  | { readonly kind: 'refused'; readonly refusal: WriteRefusal };

// A delayed write can run only if its base still matches the active skill.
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

  const named = skills.filter((skill) => skill.name === name);
  const current = named.find((skill) => skill.state === 'active');

  if ((current?.version ?? null) !== write.base) {
    return { kind: 'refused', refusal: { kind: 'stale', name, version: current?.version ?? null } };
  }

  const version = checked.skill.version;

  if (current?.version === version) {
    return { kind: 'refused', refusal: { kind: 'unchanged', name, version } };
  }

  const target = current ?? named.at(-1) ?? null;

  return {
    kind: 'write',
    name,
    version,
    files: Object.fromEntries(checked.skill.files),
    target,
    isNew: target === null,
  };
}
