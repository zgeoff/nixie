import { match } from 'ts-pattern';
import type { MatchFields, RuleCheck, RuledAction, RuledUse } from '../types.ts';
import { findArgument } from './find-argument.ts';
import { isCommandCaught } from './is-command-caught.ts';
import { isCommandCovered } from './is-command-covered.ts';
import { isPatternMatch } from './is-pattern-match.ts';
import { isPlacesMatch } from './is-places-match.ts';

// Whether the fields of a rule, or of one of its blocks, fit an action. `isCovering` reads the lists
// the way an allow rule covers an action, every value listed; otherwise on any one value, as an ask
// rule does. Effects match by name alone, so a name no installed feature has matches no action.
export function isFieldsMatch(
  fields: MatchFields,
  action: RuledAction,
  isCovering: boolean,
): boolean {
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
    (impact.price === undefined || isPriceMatch(impact.price, held.price, isCovering)) &&
    (impact.destinations === undefined || isPlacesMatch(impact.destinations, held, isCovering))
  );
}

// An unknown price may be any price, so it fits no limit of an allow and each one of an ask or a deny.
function isPriceMatch(
  limit: NonNullable<NonNullable<MatchFields['impact']>['price']>,
  held: RuledAction['impact']['price'],
  isCovering: boolean,
): boolean {
  if (held === null) {
    return !isCovering;
  }

  return (
    typeof held === 'number' &&
    (limit.atMost === undefined || held <= limit.atMost) &&
    (limit.over === undefined || held > limit.over)
  );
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

  if (check.op === 'left-out') {
    return value === undefined;
  }

  const values: readonly unknown[] = Array.isArray(value) ? value : [value];

  if (value === undefined || values.length === 0) {
    return false;
  }

  return isCovering
    ? values.every((item) => isCheckPassed(check, item, isCovering))
    : values.some((item) => isCheckPassed(check, item, isCovering));
}

type ValueCheck = Exclude<RuleCheck, { readonly op: 'left-out' }>;

function isCheckPassed(check: ValueCheck, value: unknown, isCovering: boolean): boolean {
  return match(check)
    .with({ op: 'eq' }, (eq) => isSameScalar(eq.value, value, isCovering))
    .with({ op: 'in' }, (within) =>
      within.value.some((listed) => isSameScalar(listed, value, isCovering)),
    )
    .with(
      { op: 'matches' },
      (pattern) => typeof value === 'string' && isTextMatch(pattern.value, value, isCovering),
    )
    .with(
      { op: 'first-words' },
      (first) =>
        typeof value === 'string' &&
        (isCovering ? isCommandCovered(first.value, value) : isCommandCaught(first.value, value)),
    )
    .with({ op: 'lt' }, (less) => typeof value === 'number' && value < less.value)
    .with({ op: 'gt' }, (more) => typeof value === 'number' && value > more.value)
    .exhaustive();
}

// An allow covers the exact value alone, because the operation acts on that. An ask or a deny also
// catches text that only looks the same, text in other capitals, a true or false as its text, and a number
// as any text that reads as it, such as 10.50, which an operation can take as one.
function isSameScalar(
  listed: string | number | boolean,
  value: unknown,
  isCovering: boolean,
): boolean {
  const isScalar =
    typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean';

  if (isCovering || !isScalar) {
    return listed === value;
  }

  return (
    toLower(String(listed)) === toLower(String(value)) ||
    isNumberText(listed, value) ||
    isNumberText(value, listed)
  );
}

function toLower(text: string): string {
  return text.normalize('NFC').toLowerCase().normalize('NFC');
}

function isNumberText(number: unknown, text: unknown): boolean {
  return (
    typeof number === 'number' &&
    typeof text === 'string' &&
    text.trim() !== '' &&
    Number(text) === number
  );
}

// An ask or a deny meets the pattern as it is written too, because lower case changes some letters by
// what follows them, such as a Greek sigma.
function isTextMatch(pattern: string, text: string, isCovering: boolean): boolean {
  return (
    isPatternMatch(pattern, text) ||
    (!isCovering && isPatternMatch(toLower(pattern), toLower(text)))
  );
}
