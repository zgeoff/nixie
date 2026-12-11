import type { RuleCall, RuleEntry } from '../types';
import { isRuleMatch } from './is-rule-match';

// The fields that a rule may hold and still speak for a place alone: what a rule says about which
// calls it matches beyond its destinations would narrow it to a tool, an effect or a condition.
const placeDenyFields = new Set(['id', 'outcome', 'destinations', 'note', 'expires', 'mandate']);

// A deny rule with only destinations speaks for a place alone, wherever a call reaches it.
export function isPlaceDenyRule(entry: RuleEntry): boolean {
  const rule = entry.rule;

  return (
    rule.outcome === 'deny' &&
    rule.destinations !== undefined &&
    Object.keys(rule).every((field) => placeDenyFields.has(field))
  );
}

// The ID of the first rule, by ID, whose destinations cover the host of a URL, for a fetch that no
// decision point sees, such as a redirect hop, or a page that a capture shows. Null when none does.
export function findBlockingRule(
  entries: readonly RuleEntry[],
  url: string,
  at: number,
): string | null {
  const host = URL.parse(url)?.hostname;

  if (host === undefined) {
    return null;
  }

  const call: RuleCall = {
    tool: 'web.fetch',
    effects: ['fetch'],
    context: 'conversation',
    task: null,
    args: {},
    contentArgs: [],
    destinations: [host],
    sources: [],
    at,
  };

  const blocking = entries
    .filter((entry) => isPlaceDenyRule(entry) && isRuleMatch(entry.rule, call))
    .map((entry) => entry.id)
    .toSorted();

  return blocking[0] ?? null;
}
