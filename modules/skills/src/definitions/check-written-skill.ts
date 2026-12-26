import type { Skill, SkillFile } from '../types.ts';
import { checkSkillFiles } from './check-skill-files.ts';
import { checkSkillFolder } from './check-skill-folder.ts';
import { pickTotalProblem } from './pick-total-problem.ts';

export type CheckedWrittenSkill =
  | { readonly kind: 'checked'; readonly skill: Skill }
  | { readonly kind: 'refused'; readonly problems: readonly string[] };

// The checks of a written skill: its paths, the checks of its folder, and the limit on its files in
// all. The files come as a list, so a path given twice is refused in place of losing one of the two.
// Write the files of the skill it gives back, because those are the ones it checked.
export function checkWrittenSkill(
  name: string,
  files: readonly SkillFile[],
  maxTotalBytes?: number,
): CheckedWrittenSkill {
  const paths = files.map((file) => file.path);

  const encoder = new TextEncoder();
  const bytes = new Map(files.map((file) => [file.path, encoder.encode(file.text)] as const));

  const totalProblem = pickTotalProblem(
    [...bytes.values()].map((file) => file.byteLength),
    maxTotalBytes,
  );

  const checked = checkSkillFolder(
    name,
    bytes,
    new Map(files.map((file) => [file.path, file.text])),
  );

  const problems = [
    ...checkSkillFiles(paths),
    ...checked.problems.map((problem) => `${problem.path}: ${problem.reason}`),
    ...(totalProblem === null ? [] : [`${name}: ${totalProblem}`]),
  ];

  return problems.length > 0 || checked.skill === null
    ? { kind: 'refused', problems }
    : { kind: 'checked', skill: checked.skill };
}
