import { isPlaceCovered } from '../place/is-place-covered';
import { parsePlace } from '../place/parse-place';
import type { CallDestination, PolicyPlace } from '../types';
import { isDestinationPatternMatch } from './is-destination-pattern-match';
import type { DestinationFacts } from './is-rule-destination-match';

// What the directory and the task run say about each destination of a call, in the call's order.
export function collectDestinationFacts(
  destinations: readonly CallDestination[],
  places: readonly PolicyPlace[],
  taskDestinations: readonly string[],
): readonly DestinationFacts[] {
  return destinations.map((destination) => {
    const text = { parsed: parsePlace(destination.value), raw: destination.value };
    const covering = places.filter((place) => isPlaceCovered(place.key, text));

    return {
      isKnown: covering.some((place) => place.mark === 'known'),
      isSelf: covering.some((place) => place.mark === 'self'),
      isTask: taskDestinations.some((pattern) => isTaskCovering(pattern, destination.value)),
    };
  });
}

// A task's wildcard pattern never covers an email address, so a definition that lists `*` cannot
// reach every address that a rule that names @task covers.
function isTaskCovering(pattern: string, value: string): boolean {
  return isEmailAddress(value) && pattern.includes('*')
    ? false
    : isDestinationPatternMatch(pattern, value);
}

function isEmailAddress(value: string): boolean {
  return /^[^@\s]+@[^@\s]+$/u.test(value);
}
