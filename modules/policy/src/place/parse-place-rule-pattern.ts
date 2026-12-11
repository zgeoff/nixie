import { parsePlacePattern } from './parse-place-pattern';
import type { PlaceKey } from './types';

const domainPattern = /^\*@(?<subdomains>\*\.)?(?<domain>[^\s*@/:?#\\]+)$/u;

// The place that a rule's destination pattern names, or null for a keyword, a raw text and a
// pattern that is no place. A pattern with a `*` anywhere else is no place either, so it matches
// only as text.
export function parsePlaceRulePattern(pattern: string): PlaceKey | null {
  if (pattern.startsWith('@')) {
    return null;
  }

  const domainMatch = domainPattern.exec(pattern)?.groups;

  if (domainMatch?.['domain'] !== undefined) {
    const star = domainMatch['subdomains'] === undefined ? '' : '*.';

    return parsePlacePattern(`@${star}${domainMatch['domain']}`);
  }

  if (pattern.replace(/^\*\./u, '').includes('*')) {
    return null;
  }

  return parsePlacePattern(pattern);
}
