import type { BudgetDefinition } from '@heynixie/policy/budget';
import type { RuleFileEntry, RuleFileWarning } from '@heynixie/policy/rules';
import { parseRuleFiles } from '@heynixie/policy/rules';
import type { ToolRenameWarning } from '../types';
import { DefinitionsParseError } from '../utils/definitions-parse-error';
import { renameRuleTools } from './rename-rule-tools';

export interface RuleDefinitions {
  readonly rules: readonly RuleFileEntry[];
  readonly paths: ReadonlySet<string>;
  readonly warnings: readonly RuleFileWarning[];
  readonly toolRenames: readonly ToolRenameWarning[];
}

const ruleFilePattern = /^rules\/.+\.ya?ml$/u;

// A prompts map can name a file under rules/ as a prompt part, and that file holds prompt text.
export function parseRuleDefinitions(
  texts: ReadonlyMap<string, string>,
  partFiles: ReadonlySet<string>,
  budgets: ReadonlyMap<string, BudgetDefinition>,
): RuleDefinitions {
  const files = new Map(
    [...texts].filter(([path]) => ruleFilePattern.test(path) && !partFiles.has(path)),
  );

  const parsed = parseRuleFiles(files, budgets);

  if (parsed.status === 'refused') {
    throw new DefinitionsParseError(parsed.problems);
  }

  const renamed = renameRuleTools(parsed.rules);

  return {
    rules: renamed.rules,
    paths: new Set(files.keys()),
    warnings: parsed.warnings,
    toolRenames: renamed.warnings,
  };
}
