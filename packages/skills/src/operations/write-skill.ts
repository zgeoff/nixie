import type { WriteTx } from '@heynixie/core';
import { SKILL_SUBJECT_TYPE } from '../constants.ts';
import { checkSkillFiles } from '../definitions/check-skill-files.ts';
import { checkSkillFolder } from '../definitions/check-skill-folder.ts';
import type { SkillsOptions, SkillsWriteOutput } from '../types.ts';
import { readEffectiveSkills } from './read-effective-skills.ts';

// Writes a skill's whole set of files as a new version, checked as a folder skill is, unless the
// files match the version in force.
export function writeSkill(
  tx: WriteTx,
  options: SkillsOptions,
  name: string,
  files: Readonly<Record<string, string>>,
): SkillsWriteOutput {
  const paths = Object.keys(files);

  const encoder = new TextEncoder();
  const bytes = new Map(paths.map((path) => [path, encoder.encode(files[path] ?? '')] as const));

  const checked = checkSkillFolder(name, bytes, {});

  const problems = [
    ...checkSkillFiles(paths),
    ...checked.problems.map((problem) => `${problem.path}: ${problem.reason}`),
  ];

  if (problems.length > 0 || checked.skill === null) {
    return { kind: 'refused', problems };
  }

  const current = readEffectiveSkills(tx, options).find((skill) => skill.name === name);
  const version = checked.skill.version;

  if (current?.version === version) {
    return { kind: 'unchanged', name, version };
  }

  tx.append({
    kind: 'skills.written',
    subject: { type: SKILL_SUBJECT_TYPE, id: name },
    payload: { version, files: { ...files } },
  });

  return { kind: 'applied', name, version };
}
