import type { PlaceKey } from './types';

// Nixie keeps your place levels as rules with these IDs. The pair for sites and mail domains goes to
// the repo export, and the same rules with `-personal` for addresses, phone numbers and handles stay
// out of it, as the directory keeps those out of places.yaml.
export const placeRuleBases = ['blocked', 'read', 'act', 'limits'] as const;

export type PlaceRuleBase = (typeof placeRuleBases)[number];

export type PlaceRuleScope = 'sites' | 'personal';

const personalSuffix = '-personal';

export function toPlaceRuleID(base: PlaceRuleBase, scope: PlaceRuleScope): string {
  return `place-${base}${scope === 'personal' ? personalSuffix : ''}`;
}

export const placeRuleIDs: readonly string[] = placeRuleBases.flatMap((base) => [
  toPlaceRuleID(base, 'sites'),
  toPlaceRuleID(base, 'personal'),
]);

export function isPlaceRuleID(id: string): boolean {
  return placeRuleIDs.includes(id);
}

// A site or a mail domain goes to the rules of the repo export, and every other key to the personal
// rules.
export function pickPlaceRuleScope(key: PlaceKey): PlaceRuleScope {
  return key.kind === 'site' || key.kind === 'mail_domain' ? 'sites' : 'personal';
}
