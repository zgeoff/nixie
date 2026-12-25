import { checkWrittenSkill } from '../definitions/check-written-skill.ts';
import { isNameRefused } from '../lists/is-name-refused.ts';
import { pickInForce } from '../lists/pick-in-force.ts';
import type { WriteRefusal } from '../schema/constants.ts';
import type { ListedSkill, SkillAsker, SkillFile, SkillLayer } from '../types.ts';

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

      // whether a new skill takes a name that the user switched off
      readonly isNameOff: boolean;
    }
  | { readonly kind: 'refused'; readonly refusal: WriteRefusal };

// Whether the write can still change the skill, and which one it changes. Each asker writes in their own
// layer, so the user's words never change the assistant's skill. A call held for the user runs later,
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

  const named = skills.filter((skill) => skill.name === name);
  const current = pickReplaced(named, asker);

  if ((current?.version ?? null) !== write.base) {
    return { kind: 'refused', refusal: { kind: 'stale', name, version: current?.version ?? null } };
  }

  const version = checked.skill.version;

  if (current?.version === version) {
    return { kind: 'refused', refusal: { kind: 'unchanged', name, version } };
  }

  const layer = pickLayer(asker);
  const target = named.find((skill) => skill.layer === layer) ?? null;

  return {
    kind: 'write',
    name,
    version,
    files: Object.fromEntries(checked.skill.files),
    target,
    isNew: named.length === 0,
    isNameOff: target === null && named.some((skill) => !skill.isOn),
  };
}

// The skill that a write under the name replaces for the asker: for the user the active one of their
// own, and for the assistant the one in force, which its own then stands in front of.
export function pickReplaced(
  named: readonly ListedSkill[],
  asker: SkillAsker,
): ListedSkill | undefined {
  return asker.isYou
    ? named.find((skill) => skill.layer === 'yours' && skill.state === 'active')
    : pickInForce(named)[0];
}

function pickLayer(asker: SkillAsker): SkillLayer {
  return asker.isYou ? 'yours' : 'assistant';
}
