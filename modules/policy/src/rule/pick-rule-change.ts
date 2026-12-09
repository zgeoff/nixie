import type { Rule, RuleChange, RuleOutcome } from '../types';
import { isRuleMatchInside } from './is-rule-match-inside';
import { toRuleForm } from './to-rule-form';

export function pickRuleChange(before: Rule | null, after: Rule | null): RuleChange {
  if (before === null || after === null) {
    return pickPresenceChange(before, after);
  }

  const change = mergeChanges(pickMatchChange(before, after), pickGrantChange(before, after));

  return mergeChanges(change, pickLiftChange(before, after));
}

function pickPresenceChange(before: Rule | null, after: Rule | null): RuleChange {
  if (after !== null) {
    return after.outcome === 'allow' ? 'widening' : 'narrowing';
  }

  if (before !== null) {
    return before.outcome === 'allow' ? 'narrowing' : 'widening';
  }

  return 'unchanged';
}

function mergeChanges(first: RuleChange, second: RuleChange): RuleChange {
  if (first === 'widening' || second === 'widening') {
    return 'widening';
  }

  return first === 'narrowing' || second === 'narrowing' ? 'narrowing' : 'unchanged';
}

const strictness: Readonly<Record<RuleOutcome, number>> = { allow: 0, ask: 1, deny: 2 };

function pickMatchChange(before: Rule, after: Rule): RuleChange {
  if (JSON.stringify(toMatchForm(before)) === JSON.stringify(toMatchForm(after))) {
    return 'unchanged';
  }

  // adding, removing or changing a condition widens; the same condition leaves the other fields to
  // decide, because an error acts the same on both sides
  if (before.cel !== after.cel) {
    return 'widening';
  }

  const isAfterInside = isRuleMatchInside(after, before);
  const isBeforeInside = isRuleMatchInside(before, after);

  if (before.outcome === after.outcome) {
    return pickSameOutcomeChange(after.outcome === 'allow', isAfterInside, isBeforeInside);
  }

  const isStricter = strictness[after.outcome] > strictness[before.outcome];

  return isStricter && (before.outcome === 'allow' || isBeforeInside) ? 'narrowing' : 'widening';
}

// The note and the mandate ID name a rule for you and change no call it matches. The lift changes
// what a matched call costs, so it is compared apart.
function toMatchForm(rule: Rule): Omit<Rule, 'note' | 'mandate' | 'lift'> {
  const { note: _note, mandate: _mandate, lift: _lift, ...form } = toRuleForm(rule);

  return form;
}

function pickSameOutcomeChange(
  isAllow: boolean,
  isAfterInside: boolean,
  isBeforeInside: boolean,
): RuleChange {
  if (isAfterInside && isBeforeInside) {
    return 'unchanged';
  }

  return (isAllow ? isAfterInside : isBeforeInside) ? 'narrowing' : 'widening';
}

function pickGrantChange(before: Rule, after: Rule): RuleChange {
  const granted = collectGrants(before);
  const granting = collectGrants(after);

  if (granting.some((grant) => !granted.includes(grant))) {
    return 'widening';
  }

  return granted.some((grant) => !granting.includes(grant)) ? 'narrowing' : 'unchanged';
}

// An allow rule that lists one of these tools by its exact name lets the tool do more than a match
// on its effect does, so a list that narrows the match can still widen what the rule grants.
const grantingTools: ReadonlySet<string> = new Set(['skill.write']);

// An allow rule grants destination permission to an email address only when it lists the address
// exactly, never through a pattern, so listing a new exact address widens what the rule grants even
// when the pattern it replaces matched more.
function collectGrants(rule: Rule): readonly string[] {
  if (rule.outcome !== 'allow') {
    return [];
  }

  return [
    ...(rule.tools ?? []).filter((tool) => grantingTools.has(tool)).map((tool) => `tool ${tool}`),
    ...(rule.destinations ?? [])
      .filter((destination) => isExactAddress(destination))
      .map((destination) => `address ${destination.normalize('NFC')}`),
  ];
}

function isExactAddress(destination: string): boolean {
  return !destination.includes('*') && /^[^@\s]+@[^@\s]+$/u.test(destination);
}

// An allow rule that holds a lift matches nothing, so adding a lift narrows the rule, and removing
// it turns a rule that allowed nothing into a plain allow, which widens. A lift that stays, whatever
// its figures, changes nothing.
function pickLiftChange(before: Rule, after: Rule): RuleChange {
  if (after.outcome !== 'allow') {
    return 'unchanged';
  }

  if (before.lift !== undefined && after.lift === undefined) {
    return 'widening';
  }

  return before.lift === undefined && after.lift !== undefined ? 'narrowing' : 'unchanged';
}
