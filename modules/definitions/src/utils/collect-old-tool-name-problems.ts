import { findRenamedToolName } from '@heynixie/tools/names';
import type { ParseProblem } from './definitions-parse-error';

export interface ToolNameUse {
  readonly path: string;
  readonly tool: string;
}

// A rule or budget file that names a tool by the name of an earlier release matches no call, so a
// deny or ask rule would stop holding and a budget would count nothing, with no sign of it. Each
// such name is a problem that says the name to write.
export function collectOldToolNameProblems(uses: readonly ToolNameUse[]): ParseProblem[] {
  const seen = new Set<string>();

  const problems: ParseProblem[] = [];

  for (const use of uses) {
    const current = findRenamedToolName(use.tool);
    const key = `${use.path}\n${use.tool}`;

    if (current !== null && !seen.has(key)) {
      seen.add(key);

      problems.push({
        path: use.path,
        reason: `names the tool ${use.tool}, which is now ${current}`,
      });
    }
  }

  return problems;
}
