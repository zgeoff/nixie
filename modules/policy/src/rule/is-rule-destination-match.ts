import { isPlaceCovered } from '../place/is-place-covered';
import { parsePlace } from '../place/parse-place';
import { parsePlaceRulePattern } from '../place/parse-place-rule-pattern';
import { isPlaceRuleID } from '../place/place-rule-ids';
import type { Rule } from '../types';
import { isDestinationKeyword } from './destination-keywords';
import { isDestinationPatternMatch } from './is-destination-pattern-match';

// What the directory and the task run say about one destination, which the keywords read.
export interface DestinationFacts {
  // a directory entry marked known covers it
  readonly isKnown: boolean;

  // a directory entry marked self covers it
  readonly isSelf: boolean;
  readonly isAssistant?: boolean;

  // the definition of the task run that makes the call names it
  readonly isTask: boolean;
}

const noDestinationFacts: DestinationFacts = {
  isKnown: false,
  isSelf: false,
  isTask: false,
};

// Whether a rule's destinations cover one destination. A keyword reads the facts. A deny or an ask
// rule also catches a destination that its pattern names as a place, so it can only catch more. An
// allow rule reads its text patterns as they are written, and a place rule reads them as places.
export function isRuleDestinationMatch(
  rule: Pick<Rule, 'id' | 'outcome'> & { readonly destinations?: readonly string[] | undefined },
  destination: string,
  facts: DestinationFacts = noDestinationFacts,
): boolean {
  return (rule.destinations ?? []).some((pattern) =>
    isPatternCovering(rule, pattern, destination, facts),
  );
}

function isPatternCovering(
  rule: Pick<Rule, 'id' | 'outcome'>,
  pattern: string,
  destination: string,
  facts: DestinationFacts,
): boolean {
  if (pattern.startsWith('@')) {
    return isKeywordCovering(pattern, facts);
  }

  if (isPlaceRuleID(rule.id)) {
    return isPlaceMatch(pattern, destination);
  }

  return (
    isDestinationPatternMatch(pattern, destination) ||
    (rule.outcome !== 'allow' && isPlaceMatch(pattern, destination))
  );
}

function isKeywordCovering(pattern: string, facts: DestinationFacts): boolean {
  if (!isDestinationKeyword(pattern)) {
    return false;
  }

  if (pattern === '@known') {
    return facts.isKnown;
  }

  if (pattern === '@assistant') {
    return facts.isAssistant === true;
  }

  return pattern === '@task' ? facts.isTask : facts.isSelf;
}

function isPlaceMatch(pattern: string, destination: string): boolean {
  const key = parsePlaceRulePattern(pattern);

  return key !== null && isPlaceCovered(key, { parsed: parsePlace(destination), raw: destination });
}
