import type { BudgetFileEntry, BudgetFileWarning } from '@heynixie/policy/budget';
import { parseBudgetFiles } from '@heynixie/policy/budget';
import { collectOldToolNameProblems } from '../utils/collect-old-tool-name-problems';
import { DefinitionsParseError } from '../utils/definitions-parse-error';

export interface BudgetDefinitions {
  readonly budgets: readonly BudgetFileEntry[];
  readonly paths: ReadonlySet<string>;
  readonly warnings: readonly BudgetFileWarning[];
}

const budgetFilePattern = /^budgets\/.+\.ya?ml$/u;

// A prompts map can name a file under budgets/ as a prompt part, and that file holds prompt text.
export function parseBudgetDefinitions(
  texts: ReadonlyMap<string, string>,
  partFiles: ReadonlySet<string>,
): BudgetDefinitions {
  const files = new Map(
    [...texts].filter(([path]) => budgetFilePattern.test(path) && !partFiles.has(path)),
  );

  const parsed = parseBudgetFiles(files);

  if (parsed.status === 'refused') {
    throw new DefinitionsParseError(parsed.problems);
  }

  const problems = collectOldToolNameProblems(
    parsed.budgets.flatMap((entry) =>
      entry.budget.counts.startsWith('tool:')
        ? [{ path: entry.path, tool: entry.budget.counts.slice(5) }]
        : [],
    ),
  );

  if (problems.length > 0) {
    throw new DefinitionsParseError(problems);
  }

  return { budgets: parsed.budgets, paths: new Set(files.keys()), warnings: parsed.warnings };
}
