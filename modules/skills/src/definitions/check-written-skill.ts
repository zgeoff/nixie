import type { Skill } from '../types.ts';
import { checkSkillFiles } from './check-skill-files.ts';
import { checkSkillFolder } from './check-skill-folder.ts';
import { pickTotalProblem } from './pick-total-problem.ts';

export type CheckedWrittenSkill =
  | { readonly kind: 'checked'; readonly skill: Skill }
  | { readonly kind: 'refused'; readonly problems: readonly string[] };

// The checks v1 made of a skill the assistant wrote: its paths, the folder checks of a definitions
// skill, and the limit on its files in all.
export function checkWrittenSkill(
  name: string,
  files: Readonly<Record<string, string>>,
  maxTotalBytes?: number,
): CheckedWrittenSkill {
  const paths = Object.keys(files);

  const encoder = new TextEncoder();
  const bytes = new Map(paths.map((path) => [path, encoder.encode(files[path] ?? '')] as const));

  const totalProblem = pickTotalProblem(
    [...bytes.values()].map((file) => file.byteLength),
    maxTotalBytes,
  );

  const checked = checkSkillFolder(name, bytes, new Map(Object.entries(files)));

  const problems = [
    ...checkSkillFiles(paths),
    ...checked.problems.map((problem) => `${problem.path}: ${problem.reason}`),
    ...(totalProblem === null ? [] : [`${name}: ${totalProblem}`]),
  ];

  return problems.length > 0 || checked.skill === null
    ? { kind: 'refused', problems }
    : { kind: 'checked', skill: checked.skill };
}
