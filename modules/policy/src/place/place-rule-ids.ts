import type { PlaceKey } from './types';

// Nixie keeps your blocked places as a deny rule with one of these IDs. The `-personal` rule holds
// addresses, phone numbers and handles, which stay out of the repo export. Any other rule ID is an
// ordinary rule, an older release's place-read and place-act included.
export type PlaceRuleScope = 'sites' | 'personal';

export function toPlaceRuleID(scope: PlaceRuleScope): string {
  return scope === 'personal' ? 'place-blocked-personal' : 'place-blocked';
}

export const placeRuleIDs: readonly string[] = [toPlaceRuleID('sites'), toPlaceRuleID('personal')];

export function isPlaceRuleID(id: string): boolean {
  return placeRuleIDs.includes(id);
}

// An older release wrote place-read and place-act rules that never covered a call naming no place.
// They keep that reach, so the upgrade adds no allow the user never wrote.
const legacyPlaceRuleIDs: ReadonlySet<string> = new Set([
  'place-read',
  'place-act',
  'place-read-personal',
  'place-act-personal',
]);

export function isLegacyPlaceRuleID(id: string): boolean {
  return legacyPlaceRuleIDs.has(id);
}

// A site or a mail domain goes to the rule of the repo export, and every other key to the personal
// rule.
export function pickPlaceRuleScope(key: PlaceKey): PlaceRuleScope {
  return key.kind === 'site' || key.kind === 'mail_domain' ? 'sites' : 'personal';
}
