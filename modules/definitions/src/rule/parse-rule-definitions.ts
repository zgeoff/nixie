import type { RuleFileEntry, RuleFileWarning } from '@heynixie/policy/rules';
import { parseRuleFiles } from '@heynixie/policy/rules';
import { renamedToolNames } from '@heynixie/tools/names';
import type { ToolNameUse } from '../utils/collect-old-tool-name-problems';
import { collectOldToolNameProblems } from '../utils/collect-old-tool-name-problems';
import { DefinitionsParseError } from '../utils/definitions-parse-error';

export interface RuleDefinitions {
  readonly rules: readonly RuleFileEntry[];
  readonly paths: ReadonlySet<string>;
  readonly warnings: readonly RuleFileWarning[];
}

const ruleFilePattern = /^rules\/.+\.ya?ml$/u;

// A prompts map can name a file under rules/ as a prompt part, and that file holds prompt text.
export function parseRuleDefinitions(
  texts: ReadonlyMap<string, string>,
  partFiles: ReadonlySet<string>,
): RuleDefinitions {
  const files = new Map(
    [...texts].filter(([path]) => ruleFilePattern.test(path) && !partFiles.has(path)),
  );

  const parsed = parseRuleFiles(files);

  if (parsed.status === 'refused') {
    throw new DefinitionsParseError(parsed.problems);
  }

  const problems = collectOldToolNameProblems(
    parsed.rules.flatMap((entry) => collectRuleToolUses(entry)),
  );

  if (problems.length > 0) {
    throw new DefinitionsParseError(problems);
  }

  return { rules: parsed.rules, paths: new Set(files.keys()), warnings: parsed.warnings };
}

// Each tool that a rule, or an except block of it, lists, and each old name that its condition
// compares the tool to.
function collectRuleToolUses(entry: RuleFileEntry): ToolNameUse[] {
  const lists = [entry.rule.tools, ...(entry.rule.except ?? []).map((block) => block.tools)];
  const cel = entry.rule.cel ?? '';
  const compared = [...renamedToolNames.keys()].filter((from) => isToolComparedTo(cel, from));

  return [...lists.flatMap((listed) => listed ?? []), ...compared].map((tool) => ({
    path: entry.path,
    tool,
  }));
}

// Only a comparison with the `tool` variable names a tool. An old name such as "search" is also an
// ordinary word, and a condition on an argument that holds it must still load.
function isToolComparedTo(cel: string, name: string): boolean {
  const quoted = `(["'])${RegExp.escape(name)}\\1`;

  return (
    new RegExp(`\\btool\\s*[!=]=\\s*${quoted}`, 'u').test(cel) ||
    new RegExp(`${quoted}\\s*[!=]=\\s*tool\\b`, 'u').test(cel) ||
    new RegExp(`\\btool\\s+in\\s*\\[[^\\]]*${quoted}`, 'u').test(cel)
  );
}
