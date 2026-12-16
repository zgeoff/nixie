import type { Refusal } from '@heynixie/v1-import/extension';
import { collectRulePlan } from './collect-rule-plan';
import type { LeftOutRule, RuleNames } from './collect-rule-plan';
import { renderRuleCandidate } from './render-rule-candidate';
import type { Excluded, V1RuleSource } from './types';

export interface ParsedCandidate {
  // Each reason the reader refuses the file.
  readonly problems: readonly string[];
  readonly warnings: readonly { readonly ruleID: string; readonly message: string }[];
}

export interface RuleCandidate {
  // The rules file, or null when no rule carries over.
  readonly text: string | null;
  readonly carried: readonly { readonly id: string; readonly attention: readonly string[] }[];
  readonly leftOut: readonly LeftOutRule[];
}

export interface RuleCandidateOptions extends RuleNames {
  // What this release's rules reader finds in a rules file's text.
  readonly parseRules: (text: string) => ParsedCandidate;

  // Takes the candidate once the jobs are staged. Write it only after the import activates, because
  // the candidate names the staged jobs.
  readonly keep: (candidate: RuleCandidate) => void;
}

const NO_NAMES: RuleNames = {
  operations: new Set(),
  taskOperations: new Set(),
  isToolMatch: () => true,
  v1ToolNames: {},
};

export interface CandidatePick {
  readonly refusals: readonly Refusal[];
  readonly candidate: RuleCandidate;
  readonly excluded: readonly Excluded[];
}

// Takes each v1 task's job ID by its definition ID, or a stand-in ID for a check before any write.
// The candidate is read back with this release's own reader, so a rule it would refuse stops the
// import, and each warning it gives reaches the owner as a line to check.
export function pickRuleCandidate(
  rules: V1RuleSource,
  jobIDs: ReadonlyMap<string, string>,
  reading: RuleCandidateOptions | null,
): CandidatePick {
  const inForce = rules.rules.filter((rule) => rule.rule_hash !== null);

  if (reading === null && inForce.length > 0) {
    return {
      refusals: [
        {
          code: 'rules-in-force',
          detail: `v1 holds ${String(inForce.length)} rules in force (${inForce
            .slice(0, 3)
            .map((rule) => rule.rule_id)
            .join(
              ', ',
            )}${inForce.length > 3 ? ' and more' : ''}). The import can write them as a candidate rules file for you to review, and puts none in force. Pass --rules-out with a folder that doesn't exist yet, and import again.`,
        },
      ],
      candidate: { text: null, carried: [], leftOut: [] },
      excluded: [],
    };
  }

  const plan = collectRulePlan(rules, jobIDs, reading ?? NO_NAMES);
  const leftOut = plan.leftOut;

  if (reading === null || plan.carried.length === 0 || plan.refusals.length > 0) {
    return {
      refusals: plan.refusals,
      candidate: { text: null, carried: [], leftOut },
      excluded: plan.excluded,
    };
  }

  const parsed = reading.parseRules(renderRuleCandidate(plan.carried, leftOut));

  if (parsed.problems.length > 0) {
    return {
      refusals: [
        {
          code: 'rules-unreadable',
          detail: `this release refuses v1's rules in force as the import reads them: ${parsed.problems.join('; ')}. Change or retire those rules in v1, stop v1, and import again.`,
        },
      ],
      candidate: { text: null, carried: [], leftOut },
      excluded: plan.excluded,
    };
  }

  const carried = plan.carried.map((rule) => ({
    ...rule,
    attention: [
      ...rule.attention,
      ...parsed.warnings
        .filter((warning) => warning.ruleID === rule.id)
        .map((warning) => warning.message),
    ],
  }));

  return {
    refusals: [],
    candidate: {
      text: renderRuleCandidate(carried, leftOut),
      carried: carried.map((rule) => ({ id: rule.id, attention: rule.attention })),
      leftOut,
    },
    excluded: plan.excluded,
  };
}
