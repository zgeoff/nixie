import { isKeyInside } from '../place/build-place-rules';
import { parsePlaceRulePattern } from '../place/parse-place-rule-pattern';
import { isPlaceRuleID } from '../place/place-rule-ids';
import { toPlaceRulePattern } from '../place/to-place-rule-pattern';
import { isDestinationKeyword } from './destination-keywords';
import { isDestinationPatternMatch } from './is-destination-pattern-match';
import { isPatternInside } from './is-pattern-inside';

export interface DestinationRuleKind {
  readonly id: string;
  readonly isAllow: boolean;
}

// Whether every destination that the inner pattern covers is covered by the outer pattern, in a
// rule of this ID and outcome. A pattern that no proof reaches is not inside, so a change that the
// check cannot prove counts as a widening.
export function isDestinationInside(
  inner: string,
  outer: string,
  rule: DestinationRuleKind,
): boolean {
  if (isDestinationKeyword(outer) || isDestinationKeyword(inner) || inner.startsWith('@')) {
    const sameOwner =
      (inner === '@self' && outer === '@owner') || (inner === '@owner' && outer === '@self');

    return (
      sameOwner ||
      inner === outer ||
      (!isPlaceRuleID(rule.id) && isDestinationKeyword(inner) && isUniversal(outer))
    );
  }

  if (isPlaceRuleID(rule.id)) {
    return isPlaceInside(inner, outer);
  }

  if (isPatternInside(inner, outer) && (rule.isAllow || isCaughtAsPlace(inner, outer))) {
    return true;
  }

  // A pattern with no wildcard matches only its own text, which parses as the place it names
  if (!rule.isAllow && !inner.includes('*') && isPlaceInside(inner, outer)) {
    return true;
  }

  return !rule.isAllow && isUniversal(outer);
}

function isUniversal(pattern: string): boolean {
  return /^\*+$/u.test(pattern);
}

function isPlaceInside(inner: string, outer: string): boolean {
  const narrow = parsePlaceRulePattern(inner);
  const broad = parsePlaceRulePattern(outer);

  if (narrow === null || broad === null) {
    return false;
  }

  return JSON.stringify(narrow) === JSON.stringify(broad) || isKeyInside(narrow, broad);
}

// A deny or an ask rule also catches what its pattern names as a place, so the inner pattern lies
// inside the outer one only when its places do too.
function isCaughtAsPlace(inner: string, outer: string): boolean {
  const key = parsePlaceRulePattern(inner);

  return (
    key === null ||
    isPlaceInside(inner, outer) ||
    ((key.kind === 'address' || key.kind === 'handle') &&
      isDestinationPatternMatch(outer, toPlaceRulePattern(key)))
  );
}
