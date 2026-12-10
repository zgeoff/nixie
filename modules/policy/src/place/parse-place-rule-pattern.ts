import { parsePlacePattern } from './parse-place-pattern';
import type { PlaceKey } from './types';

const mailDomainPattern = /^\*@(?<subdomains>\*\.)?(?<domain>[^\s*@/:?#\\]+)$/u;

// The place that a rule's destination pattern names, or null for a keyword, a raw text and a
// pattern that is no place. A pattern with a `*` anywhere else is no place either, so it matches
// only as text.
export function parsePlaceRulePattern(pattern: string): PlaceKey | null {
  if (pattern.startsWith('@')) {
    return null;
  }

  const mail = mailDomainPattern.exec(pattern)?.groups;

  if (mail?.['domain'] !== undefined) {
    return parsePlacePattern(`@${mail['subdomains'] === undefined ? '' : '*.'}${mail['domain']}`);
  }

  if (pattern.replace(/^\*\./u, '').includes('*')) {
    return null;
  }

  return parsePlacePattern(pattern);
}
