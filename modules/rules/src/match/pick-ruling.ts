import { match } from 'ts-pattern';
import type { ConditionError, RuleMatch, RuledAction, RulingKind, StoredRule } from '../types.ts';
import { findConditionError } from './find-condition-error.ts';
import type { MatchContext } from './match-rule.ts';
import { matchRule } from './match-rule.ts';

type HeldBy =
  | { readonly by: 'ask-rule'; readonly rule: string }
  | { readonly by: 'condition-error'; readonly rule: string }
  | { readonly by: 'no-rule' };

export interface DeniedBy {
  readonly rule: string;
  readonly note?: string;
}

export interface RulesRuling {
  readonly kind: RulingKind;
  readonly text: string;
  readonly credits: readonly StoredRule[];

  // why an ask held the action, by the rule's name, for the words a client puts on it
  readonly held?: HeldBy;

  // each rule that refused the action, by its name, for the words a client puts on it
  readonly deniedBy?: readonly DeniedBy[];

  // each rule that might have applied and whose condition failed, left out when none did
  readonly conditionErrors?: readonly ConditionError[];
}

// The fixed order, whatever the rules' names or read order: a matching deny refuses; then a rule
// that can't be checked, a matching ask, or a price with no rate asks; then a matching allow allows;
// else ask. Every rule of the deciding kind is credited. An unreadable rule might match anything.
export function pickRuling(
  rules: readonly StoredRule[],
  action: RuledAction,
  toContext: (rule: StoredRule) => MatchContext,
): RulesRuling {
  const sorted = rules.toSorted((left, right) => (left.item.id < right.item.id ? -1 : 1));

  const conditionErrors = sorted.flatMap((rule) =>
    rule.body === null ? [] : (findConditionError(rule.body, action, toContext(rule)) ?? []),
  );

  return {
    ...pickDecision(
      sorted.map((rule) => ({ rule, result: pickMatch(rule, action, toContext) })),
      action,
    ),
    ...(conditionErrors.length === 0 ? {} : { conditionErrors }),
  };
}

interface Matched {
  readonly rule: StoredRule;
  readonly result: RuleMatch;
}

const MISSING_RATE_TEXT = 'nixie has no exchange rate today, so it does not know what it costs';

function pickDecision(matched: readonly Matched[], action: RuledAction): RulesRuling {
  const denied = matched.filter(
    (entry) => entry.rule.body?.ruling === 'deny' && entry.result === 'match',
  );

  if (denied.length > 0) {
    return {
      ...buildRuling('deny', denied, action.operation),
      deniedBy: denied.flatMap((entry) => collectDeniedBy(entry.rule)),
    };
  }

  const asked = matched.filter(
    (entry) =>
      entry.result === 'error' || (entry.rule.body?.ruling === 'ask' && entry.result === 'match'),
  );

  if (asked.length > 0) {
    const held = pickHeldBy(asked);

    return {
      ...buildRuling('ask', asked, action.operation),
      ...(held === null ? {} : { held }),
    };
  }

  if (action.impact.price === null) {
    return { kind: 'ask', text: MISSING_RATE_TEXT, credits: [] };
  }

  const allowed = matched.filter(
    (entry) => entry.rule.body?.ruling === 'allow' && entry.result === 'match',
  );

  if (allowed.length > 0) {
    return buildRuling('allow', allowed, action.operation);
  }

  return {
    kind: 'ask',
    text: `no rule allows ${action.operation}`,
    credits: [],
    held: { by: 'no-rule' },
  };
}

function buildRuling(kind: RulingKind, entries: readonly Matched[], operation: string) {
  return {
    kind,
    text: entries.map((entry) => renderReason(entry, operation)).join('; '),
    credits: entries.map((entry) => entry.rule),
  };
}

function renderReason(entry: Matched, operation: string): string {
  const body = entry.rule.body;

  if (body === null) {
    return `the rule ${entry.rule.shortID} can't be read, so it may decide ${operation}`;
  }

  const sentence =
    entry.result === 'error'
      ? `may decide ${operation}, and can't be checked`
      : renderVerb(body.ruling, operation);

  const named = `the rule ${body.name} ${sentence}`;

  return body.note === undefined ? named : `${named} (${body.note})`;
}

function renderVerb(kind: RulingKind, operation: string): string {
  return match(kind)
    .with('deny', () => `refuses ${operation}`)
    .with('ask', () => `asks before ${operation}`)
    .with('allow', () => `allows ${operation}`)
    .exhaustive();
}

function collectDeniedBy(rule: StoredRule): readonly DeniedBy[] {
  const body = rule.body;

  return body === null
    ? []
    : [{ rule: body.name, ...(body.note === undefined ? {} : { note: body.note }) }];
}

// A matching ask rule names the hold before a rule whose condition failed. A rule that can't be
// read has no name to give, so it leaves the hold to the text alone.
function pickHeldBy(asked: readonly Matched[]): HeldBy | null {
  const rule = asked.find((entry) => entry.result === 'match')?.rule.body;

  if (rule !== undefined && rule !== null) {
    return { by: 'ask-rule', rule: rule.name };
  }

  const failed = asked.find((entry) => entry.rule.body !== null)?.rule.body;

  return failed === undefined || failed === null
    ? null
    : { by: 'condition-error', rule: failed.name };
}

function pickMatch(
  rule: StoredRule,
  action: RuledAction,
  toContext: (rule: StoredRule) => MatchContext,
): RuleMatch {
  return rule.body === null ? 'error' : matchRule(rule.body, action, toContext(rule));
}
