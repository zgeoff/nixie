import { checkWrittenSkill } from '../definitions/check-written-skill.ts';
import type { WriteRefusal } from '../schema/constants.ts';
import { pickSkillView } from '../state/pick-skill-view.ts';
import type { ListedSkill, SkillLayer } from '../types.ts';

export interface SkillWrite {
  readonly name: string;

  // the version the write was asked against, or null for a new skill
  readonly base: string | null;
  readonly files: Readonly<Record<string, string>>;
}

export type SkillWriteStep =
  | {
      readonly kind: 'write';
      readonly write: SkillWrite;
      readonly version: string;

      // the writer's own skill of that name, or null for none yet
      readonly target: ListedSkill | null;
    }
  | { readonly kind: 'refused'; readonly refusal: WriteRefusal };

// Whether the write can still change the skill. A call held for the owner runs later, so a skill that
// changed in between makes the write stale, as v1 lapsed it.
export function pickSkillWrite(
  skills: readonly ListedSkill[],
  layer: SkillLayer,
  write: SkillWrite,
): SkillWriteStep {
  const name = write.name;
  const checked = checkWrittenSkill(name, write.files);

  if (checked.kind === 'refused') {
    return { kind: 'refused', refusal: checked };
  }

  const current = pickSkillView(skills, layer).find((skill) => skill.name === name);

  if ((current?.version ?? null) !== write.base) {
    return { kind: 'refused', refusal: { kind: 'stale', name, version: current?.version ?? null } };
  }

  const version = checked.skill.version;

  if (current?.version === version) {
    return { kind: 'refused', refusal: { kind: 'unchanged', name, version } };
  }

  const target = skills.find((skill) => skill.layer === layer && skill.name === name);

  return { kind: 'write', write, version, target: target ?? null };
}
