import { match } from 'ts-pattern';
import { evaluateCondition } from '../condition/evaluate-condition.ts';
import type { ConditionInput } from '../condition/types.ts';
import { PLACE_LIST_NAME } from '../constants.ts';
import type {
  MatchFields,
  RuleBody,
  RuleCheck,
  RuleMatch,
  RuledAction,
  RuledPlace,
  RuledUse,
} from '../types.ts';
import { findArgument } from './find-argument.ts';
import { isPatternMatch } from './is-pattern-match.ts';

// What matching one rule needs besides the rule and the action: the condition's view of the action.
export interface MatchContext {
  readonly condition: ConditionInput;
}

// A condition that errors is no match for an allow, and an error for an ask or a deny, which then
// asks. An expired rule matches nothing.
export function matchRule(rule: RuleBody, action: RuledAction, context: MatchContext): RuleMatch {
  if (!isFixedMatch(rule, action)) {
    return 'miss';
  }

  if (rule.condition === undefined) {
    return 'match';
  }

  const result = evaluateCondition({ cel: rule.condition, note: rule.note }, context.condition);

  return match(result)
    .with({ kind: 'true' }, (): RuleMatch => 'match')
    .with({ kind: 'false' }, (): RuleMatch => 'miss')
    .with({ kind: 'error' }, (): RuleMatch => (rule.ruling === 'allow' ? 'miss' : 'error'))
    .exhaustive();
}

// A block reads the lists the other way to its rule, so an action that a block covers only in part
// gets the stricter outcome. Effects match by name alone, so a name no installed feature has matches
// no action, in the rule and in a block alike.
function isFixedMatch(rule: RuleBody, action: RuledAction): boolean {
  const isAllow = rule.ruling === 'allow';

  return (
    (rule.expiresAtMs === undefined || action.atMs < rule.expiresAtMs) &&
    isFieldsMatch(rule, action, isAllow) &&
    !(rule.except ?? []).some((block) => isFieldsMatch(block, action, !isAllow))
  );
}

// `isCovering` reads the lists the way an allow rule covers an action, every value listed;
// otherwise on any one value, as an ask rule does.
function isFieldsMatch(fields: MatchFields, action: RuledAction, isCovering: boolean): boolean {
  return (
    (fields.effects === undefined || isEffectsMatch(fields.effects, action.effects, isCovering)) &&
    (fields.impact === undefined || isImpactMatch(fields.impact, action, isCovering)) &&
    (fields.cause === undefined ||
      action.cause.some((ref) => fields.cause?.includes(ref.type) === true)) &&
    (fields.subjects === undefined ||
      action.cause.some(
        (ref) =>
          fields.subjects?.some((subject) => subject.type === ref.type && subject.id === ref.id) ===
          true,
      )) &&
    (fields.uses === undefined || isUsesMatch(fields.uses, action.impact.uses ?? [], isCovering)) &&
    (fields.actors === undefined || fields.actors.includes(action.actorID)) &&
    (fields.checks === undefined ||
      fields.checks.every((check) => isCheckMet(check, action.input, isCovering)))
  );
}

function isEffectsMatch(
  patterns: readonly string[],
  effects: readonly string[],
  isCovering: boolean,
): boolean {
  const isListed = (effect: string) => patterns.some((pattern) => isPatternMatch(pattern, effect));

  return isCovering
    ? effects.length > 0 && effects.every((effect) => isListed(effect))
    : effects.some((effect) => isListed(effect));
}

function isImpactMatch(
  impact: NonNullable<MatchFields['impact']>,
  action: RuledAction,
  isCovering: boolean,
): boolean {
  const held = action.impact;

  return (
    (impact.changesData === undefined || impact.changesData === held.changesData) &&
    (impact.undoable === undefined || impact.undoable === held.undoable) &&
    (impact.widensAccess === undefined || impact.widensAccess === held.widensAccess) &&
    (impact.price === undefined || isPriceMatch(impact.price, held.price)) &&
    (impact.destinations === undefined ||
      isDestinationsMatch(impact.destinations, held.destinations, isCovering))
  );
}

function isPriceMatch(
  limit: NonNullable<NonNullable<MatchFields['impact']>['price']>,
  held: RuledAction['impact']['price'],
): boolean {
  return (
    typeof held === 'number' &&
    (limit.atMost === undefined || held <= limit.atMost) &&
    (limit.over === undefined || held > limit.over)
  );
}

type DestinationList = NonNullable<NonNullable<MatchFields['impact']>['destinations']>;

// An allow rule's list covers an action that reaches no place.
function isDestinationsMatch(
  listed: DestinationList,
  held: RuledAction['impact']['destinations'],
  isCovering: boolean,
): boolean {
  if (listed === 'none') {
    return held.length === 0;
  }

  const isFit = (place: RuledPlace) =>
    listed.some(
      (entry) =>
        entry.kind === place.kind &&
        (entry.in === undefined || entry.in.some((pattern) => isPlaceListed(pattern, place))),
    );

  return isCovering ? held.every((place) => isFit(place)) : held.some((place) => isFit(place));
}

// A name such as @known stands for a list that another feature keeps. A name that nothing keeps
// holds no place, and the editor flags it.
function isPlaceListed(pattern: string, place: RuledPlace): boolean {
  return PLACE_LIST_NAME.test(pattern)
    ? place.lists?.includes(pattern) === true
    : isPatternMatch(pattern, place.id);
}

// A list speaks only for the types it names, so an allow for one skill doesn't have to name every
// other thing the action uses. A thing with no short ID fits only an entry that lists no IDs.
function isUsesMatch(
  listed: NonNullable<MatchFields['uses']>,
  held: readonly RuledUse[],
  isCovering: boolean,
): boolean {
  const named = held.filter((ref) => listed.some((entry) => entry.type === ref.type));

  const isFit = (ref: RuledUse) =>
    listed.some(
      (entry) =>
        entry.type === ref.type &&
        (entry.in === undefined || (ref.id !== null && entry.in.includes(ref.id))),
    );

  return isCovering
    ? named.length > 0 && named.every((ref) => isFit(ref))
    : named.some((ref) => isFit(ref));
}

function isCheckMet(check: RuleCheck, input: unknown, isCovering: boolean): boolean {
  const value = findArgument(input, check.arg);
  const values: readonly unknown[] = Array.isArray(value) ? value : [value];

  if (value === undefined || values.length === 0) {
    return false;
  }

  return isCovering
    ? values.every((item) => isCheckPassed(check, item))
    : values.some((item) => isCheckPassed(check, item));
}

function isCheckPassed(check: RuleCheck, value: unknown): boolean {
  return match(check)
    .with({ op: 'eq' }, (eq) => isSameScalar(eq.value, value))
    .with({ op: 'in' }, (within) => within.value.some((listed) => isSameScalar(listed, value)))
    .with(
      { op: 'matches' },
      (pattern) => typeof value === 'string' && isPatternMatch(pattern.value, value),
    )
    .with({ op: 'lt' }, (less) => typeof value === 'number' && value < less.value)
    .with({ op: 'gt' }, (more) => typeof value === 'number' && value > more.value)
    .exhaustive();
}

function isSameScalar(listed: string | number | boolean, value: unknown): boolean {
  return typeof listed === 'string' && typeof value === 'string'
    ? listed.normalize('NFC') === value.normalize('NFC')
    : listed === value;
}
