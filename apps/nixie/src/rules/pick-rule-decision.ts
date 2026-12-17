import type { Decision } from '@heynixie/core';
import { matchRule } from './match-rule.ts';
import type { NixieRule, RuleCall } from './types.ts';

// v1's order: a matching deny refuses; then a deny whose condition errored, or a matching ask,
// holds the call for the owner; then a matching allow lets it run; and a call no rule allows holds.
// Among rules of one outcome the lowest ID decides, whatever the order of the files.
export function pickRuleDecision(rules: readonly NixieRule[], call: RuleCall): Decision {
  const sorted = rules.toSorted((left, right) => (left.id < right.id ? -1 : 1));
  const matched = sorted.map((rule) => ({ rule, result: matchRule(rule, call) }));
  const denied = matched.find((entry) => entry.rule.outcome === 'deny' && entry.result === 'match');

  if (denied !== undefined) {
    return { kind: 'deny', reason: renderReason(denied.rule, `refuses ${call.operation}`) };
  }

  const erroredDeny = matched.find(
    (entry) => entry.rule.outcome === 'deny' && entry.result === 'error',
  );

  if (erroredDeny !== undefined) {
    return {
      kind: 'hold',
      reason: renderReason(
        erroredDeny.rule,
        `may refuse ${call.operation}, and its condition can't be checked`,
      ),
    };
  }

  const asked = matched.find((entry) => entry.rule.outcome === 'ask' && entry.result !== 'miss');

  if (asked !== undefined) {
    return { kind: 'hold', reason: renderReason(asked.rule, `asks before ${call.operation}`) };
  }

  const allowed = matched.find(
    (entry) => entry.rule.outcome === 'allow' && entry.result === 'match',
  );

  if (allowed !== undefined) {
    return { kind: 'allow' };
  }

  return { kind: 'hold', reason: `no rule allows ${call.operation}` };
}

function renderReason(rule: NixieRule, sentence: string): string {
  return rule.note === undefined
    ? `the rule ${rule.id} ${sentence}`
    : `the rule ${rule.id} ${sentence} (${rule.note})`;
}
