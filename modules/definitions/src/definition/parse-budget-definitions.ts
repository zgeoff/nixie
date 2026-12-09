import type { BudgetFileEntry, BudgetFileWarning } from '@heynixie/policy/budget';
import { parseBudgetFiles } from '@heynixie/policy/budget';
import type { ToolRenameWarning } from '../types';
import { DefinitionsParseError } from '../utils/definitions-parse-error';
import { renameBudgetTools } from './rename-budget-tools';

export interface BudgetDefinitions {
  readonly budgets: readonly BudgetFileEntry[];
  readonly paths: ReadonlySet<string>;
  readonly warnings: readonly BudgetFileWarning[];
  readonly toolRenames: readonly ToolRenameWarning[];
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

  const renamed = renameBudgetTools(parsed.budgets);

  return {
    budgets: renamed.budgets,
    paths: new Set(files.keys()),
    warnings: parsed.warnings,
    toolRenames: renamed.warnings,
  };
}
