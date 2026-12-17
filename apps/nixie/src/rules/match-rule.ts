import { match } from 'ts-pattern';
import { findArgument } from './find-argument.ts';
import { isPatternMatch } from './is-pattern-match.ts';
import type { NixieRule, RuleCall, RuleCheck, RuleMatchFields } from './types.ts';

export type RuleMatch = 'match' | 'miss' | 'error';

// A rule whose fixed fields match answers error when it holds a condition, which this release
// reads as one that errors on every call.
export function matchRule(rule: NixieRule, call: RuleCall): RuleMatch {
  if (!isFixedMatch(rule, call)) {
    return 'miss';
  }

  return rule.hasCondition ? 'error' : 'match';
}

// v1's older allow rules that cover only a call naming a place.
const PLACE_ONLY_IDS: ReadonlySet<string> = new Set([
  'place-read',
  'place-act',
  'place-read-personal',
  'place-act-personal',
]);

// A block reads the lists the other way to its rule, so a call a block covers only in part gets
// the stricter outcome.
function isFixedMatch(rule: NixieRule, call: RuleCall): boolean {
  const isAllow = rule.outcome === 'allow';

  return (
    (rule.expiresAtMs === undefined || call.nowMs < rule.expiresAtMs) &&
    isFieldsMatch(rule, call, {
      isCovering: isAllow,
      isVacuous: isAllow && !PLACE_ONLY_IDS.has(rule.id),
    }) &&
    !(rule.except ?? []).some((block) =>
      isFieldsMatch(block, call, { isCovering: !isAllow, isVacuous: false }),
    )
  );
}

interface FieldsRead {
  // Read the lists as an allow rule covers a call, every value listed; otherwise on any one value.
  readonly isCovering: boolean;

  // Whether a destination list covers a call that names no destination.
  readonly isVacuous: boolean;
}

// No call of these operations names a destination or a vault entry.
function isFieldsMatch(fields: RuleMatchFields, call: RuleCall, read: FieldsRead): boolean {
  return (
    (fields.tools === undefined ||
      fields.tools.some((pattern) => isPatternMatch(pattern, call.operation))) &&
    (fields.contexts === undefined || fields.contexts.includes(call.context)) &&
    (fields.tasks === undefined || (call.task !== null && fields.tasks.includes(call.task))) &&
    (fields.effects === undefined || isListMatch(fields.effects, call.effects, read.isCovering)) &&
    fields.vaultGroups === undefined &&
    (fields.destinations === undefined || (read.isCovering && read.isVacuous)) &&
    (fields.checks === undefined ||
      fields.checks.every((check) => isCheckMet(check, call.input, read.isCovering)))
  );
}

function isListMatch<Item>(
  listed: readonly Item[],
  held: readonly Item[],
  isCovering: boolean,
): boolean {
  return isCovering
    ? held.length > 0 && held.every((item) => listed.includes(item))
    : held.some((item) => listed.includes(item));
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
    .exhaustive();
}

function isSameScalar(listed: string | number | boolean, value: unknown): boolean {
  return typeof listed === 'string' && typeof value === 'string'
    ? listed.normalize('NFC') === value.normalize('NFC')
    : listed === value;
}
