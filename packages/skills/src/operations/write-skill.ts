import type { WriteTx } from '@heynixie/core';
import { SKILL_SUBJECT_TYPE } from '../constants.ts';
import { checkWrittenSkill } from '../definitions/check-written-skill.ts';
import type { SkillsOptions, SkillsWriteOutput } from '../types.ts';
import { readEffectiveSkills } from './read-effective-skills.ts';

export interface SkillWrite {
  readonly name: string;
  readonly base: string | null;
  readonly files: Readonly<Record<string, string>>;
}

// Writes a skill's whole set of files as a new version. base is the version the write was asked
// against, or null for a new skill: a call held for the owner runs later, so a skill that changed
// in between makes the write stale, as v1 lapsed it.
export function writeSkill(
  tx: WriteTx,
  options: SkillsOptions,
  write: SkillWrite,
): SkillsWriteOutput {
  const name = write.name;
  const checked = checkWrittenSkill(name, write.files);

  if (checked.kind === 'refused') {
    return checked;
  }

  const current = readEffectiveSkills(tx, options).find((skill) => skill.name === name);

  if ((current?.version ?? null) !== write.base) {
    return { kind: 'stale', name, version: current?.version ?? null };
  }

  const version = checked.skill.version;

  if (current?.version === version) {
    return { kind: 'unchanged', name, version };
  }

  tx.append({
    kind: 'skills.written',
    subject: { type: SKILL_SUBJECT_TYPE, id: name },
    payload: { version, files: { ...write.files } },
  });

  return { kind: 'applied', name, version };
}
