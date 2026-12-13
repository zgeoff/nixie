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
  assistantEmail?: string,
): readonly DestinationFacts[] {
  const mailbox = assistantEmail === undefined ? null : parsePlace(assistantEmail);

  return destinations.map((destination) => {
    const text = { parsed: parsePlace(destination.value), raw: destination.value };
    const covering = places.filter((place) => isPlaceCovered(place.key, text));

    return {
      isKnown: covering.some((place) => place.mark === 'known'),
      isAssistant:
        mailbox?.kind === 'address' &&
        text.parsed?.kind === 'address' &&
        mailbox.address === text.parsed.address,
      isSelf: covering.some((place) => place.mark === 'self'),
      isTask: taskDestinations.some((pattern) =>
        isDestinationPatternMatch(pattern, destination.value),
      ),
    };
  });
}
