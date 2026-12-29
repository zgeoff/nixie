import { match } from 'ts-pattern';
import type { ConditionError, RuleMatch, RuledAction, RulingKind, StoredRule } from '../types.ts';
import { findConditionError } from './find-condition-error.ts';
import type { MatchContext } from './match-rule.ts';
import { matchRule } from './match-rule.ts';

type HeldBy =
  | { readonly by: 'ask-rule'; readonly rule: string }
  | { readonly by: 'condition-error'; readonly rule: string }
  | { readonly by: 'no-rule' };

interface DeniedBy {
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

// Whatever the read order: a matching deny refuses; then a rule that can't be checked, or a matching
// ask, asks; then a matching allow allows; else ask. Every rule of the deciding kind is credited.
// ceilingID's ask and deny rules bind the action too, and its allow rules count for nothing.
export function pickRuling(
  rules: readonly StoredRule[],
  action: RuledAction,
  toContext: (rule: StoredRule) => MatchContext,
  ceilingID: string | null = null,
): RulesRuling {
  const sorted = rules.toSorted((left, right) => (left.item.id < right.item.id ? -1 : 1));
  const matched = sorted.map((rule) => matchStored(rule, action, toContext(rule), ceilingID));
  const conditionErrors = matched.flatMap((entry) => entry.error ?? []);

  return {
    ...pickDecision(matched, action),
    ...(conditionErrors.length === 0 ? {} : { conditionErrors }),
  };
}

interface Matched {
  readonly rule: StoredRule;
  readonly result: RuleMatch;
  readonly error: ConditionError | null;
}

// One rule against the action as its actor takes it, and for an ask or a deny, as the ceiling would
// take it too. The rule counts once, by whichever of the two it holds harder.
function matchStored(
  rule: StoredRule,
  action: RuledAction,
  context: MatchContext,
  ceilingID: string | null,
): Matched {
  const body = rule.body;

  if (body === null) {
    return { rule, result: 'error', error: null };
  }

  const own = {
    rule,
    result: matchRule(body, action, context),
    error: findConditionError(body, action, context),
  };

  if (ceilingID === null || body.ruling === 'allow') {
    return own;
  }

  const capped = { ...action, actorID: ceilingID };
  const cappedContext = { condition: { ...context.condition, actor: ceilingID } };
  const bound = matchRule(body, capped, cappedContext);

  return {
    rule,
    result: pickStronger(own.result, bound),
    error: own.error ?? findConditionError(body, capped, cappedContext),
  };
}

function pickStronger(own: RuleMatch, bound: RuleMatch): RuleMatch {
  if (own === 'match' || bound === 'match') {
    return 'match';
  }

  return own === 'error' || bound === 'error' ? 'error' : 'miss';
}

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
