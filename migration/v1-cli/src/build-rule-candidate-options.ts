import {
  NIXIE_TASK_OPERATIONS,
  V1_TOOL_NAMES,
  isPatternMatch,
  nixieAssistantEffects,
  parseRuleFiles,
} from '@heynixie/nixie';
import type { ParsedCandidate, RuleCandidate, RuleCandidateOptions } from '@heynixie/v1-tasks';

// Reads v1's rules with this release's operation names and its own rules reader, the one nixie
// start uses.
export function buildRuleCandidateOptions(
  keep: (candidate: RuleCandidate) => void,
): RuleCandidateOptions {
  return {
    operations: new Set(Object.keys(nixieAssistantEffects)),
    taskOperations: new Set(NIXIE_TASK_OPERATIONS),
    isToolMatch: isPatternMatch,
    v1ToolNames: V1_TOOL_NAMES,
    parseRules: parseCandidate,
    keep,
  };
}

export const RULE_CANDIDATE_FILE = 'v1-rules.yaml';

function parseCandidate(text: string): ParsedCandidate {
  const parsed = parseRuleFiles(new Map([[RULE_CANDIDATE_FILE, text]]));

  return parsed.kind === 'refused'
    ? { problems: parsed.problems.map((problem) => problem.reason), warnings: [] }
    : {
        problems: [],
        warnings: parsed.warnings.map((warning) => ({
          ruleID: warning.ruleID,
          message: warning.message,
        })),
      };
}
