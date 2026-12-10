import { parsePlace } from '../place/parse-place';
import { isDestinationPatternMatch } from './is-destination-pattern-match';

// Whether a rule's destination pattern holds a `*` and can match an email address, such as `*`,
// `*@example.org` or `*.example.org`. A pattern for sites only, such as `https://example.test/*`, has
// no address in its reach.
export function isAddressPattern(pattern: string): boolean {
  const parts = pattern.split('*');

  if (parts.length === 1) {
    return false;
  }

  const candidates = [parts.join('a'), ...parts.slice(1).map((_, at) => fillStar(parts, at))];

  return candidates.some(
    (candidate) =>
      parsePlace(candidate)?.kind === 'address' && isDestinationPatternMatch(pattern, candidate),
  );
}

// Fills the star after one part with a whole address, and every other star with a letter.
function fillStar(parts: readonly string[], address: number): string {
  return parts.reduce(
    (text, part, at) => (at === 0 ? part : `${text}${at - 1 === address ? 'a@a' : 'a'}${part}`),
    '',
  );
}
