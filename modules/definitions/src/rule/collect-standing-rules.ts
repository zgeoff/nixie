import { describeCondition, renderRule } from '@heynixie/policy/rules';
import type { RuleCondition, RuleGroupNames } from '@heynixie/policy/rules';
import type { RuleInForceEntry } from './read-rules-in-force';

export interface StandingRule {
  readonly ruleID: string;
  readonly sentence: string;
  readonly condition?: RuleCondition;
}

// The allow and ask rules that can match a conversation call outside any mandate. A rule limited to
// task definitions matches only a task run, and an expired rule matches nothing.
export function collectStandingRules(
  inForce: readonly RuleInForceEntry[],
  now: number,
  groupNames?: RuleGroupNames,
  ownerName?: string,
): readonly StandingRule[] {
  return inForce
    .filter(
      (entry) =>
        entry.rule.rule.outcome !== 'deny' &&
        entry.rule.rule.mandate === undefined &&
        entry.rule.rule.tasks === undefined &&
        (entry.rule.rule.contexts === undefined ||
          entry.rule.rule.contexts.includes('conversation')) &&
        (entry.rule.rule.expires === undefined || Date.parse(entry.rule.rule.expires) > now),
    )
    .map((entry) => toStandingRule(entry, groupNames, ownerName));
}

function toStandingRule(
  entry: RuleInForceEntry,
  groupNames?: RuleGroupNames,
  ownerName?: string,
): StandingRule {
  const condition = describeCondition(entry.rule.rule, 'you');

  return {
    ruleID: entry.rule.rule.id,
    sentence: renderRule(entry.rule.rule, groupNames, ownerName),
    ...(condition === undefined ? {} : { condition }),
  };
}
