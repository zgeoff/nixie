import type { Effect, Rule } from '../types';
import { listPlaceActEffects, placeReadEffects } from './list-place-act-effects';
import { pickPlaceRuleScope, toPlaceRuleID } from './place-rule-ids';
import type { PlaceRuleScope } from './place-rule-ids';
import { toPlaceRulePattern } from './to-place-rule-pattern';
import type { PlaceKey, PlaceLevel } from './types';

// An entry as an older release held it: a key and a level.
export interface LeveledPlace {
  readonly key: PlaceKey;
  readonly level: PlaceLevel;
}

export interface BuiltPlaceRule {
  readonly id: string;
  readonly rule: Omit<Rule, 'id'>;
}

const scopes: readonly PlaceRuleScope[] = ['sites', 'personal'];

// The place rules that give each entry the authority its level gave. A call to one place gains no
// allow that its level lacked. place-act always lists @owner, so your own places act as they did.
export function buildPlaceRules(places: readonly LeveledPlace[]): readonly BuiltPlaceRule[] {
  return scopes.flatMap((scope) => buildScopeRules(places, scope));
}

const placeNotes = {
  blocked: 'The places you blocked.',
  read: 'The places you trust to read.',
  act: 'Yourself, and the places you trust to act. No place allows a purchase.',
  limits: 'A place you hold at a lower level than a place that covers it.',
} as const;

function buildScopeRules(
  places: readonly LeveledPlace[],
  scope: PlaceRuleScope,
): readonly BuiltPlaceRule[] {
  const inScope = places.filter((place) => pickPlaceRuleScope(place.key) === scope);

  const patternsAt = (...levels: PlaceLevel[]): string[] => [
    ...new Set(
      inScope
        .filter((place) => levels.includes(place.level) && place.key.kind !== 'raw')
        .map((place) => toPlaceRulePattern(place.key)),
    ),
  ];

  const limits = collectLimits(inScope);

  return [
    ...buildBodyRule('blocked', scope, patternsAt('blocked')),
    ...buildBodyRule('read', scope, patternsAt('read', 'act')),
    ...buildBodyRule('act', scope, patternsAt('act')),
    ...(limits === null
      ? []
      : [
          {
            id: toPlaceRuleID('limits', scope),
            rule: {
              outcome: 'ask' as const,
              effects: limits.effects,
              destinations: limits.destinations,
              note: placeNotes.limits,
            },
          },
        ]),
  ];
}

// The body of the place rule of one kind with these places. place-act always lists @owner, so your
// own places act as they did, and the other kinds need a place to be worth a rule.
export function buildPlaceRuleBody(
  base: 'blocked' | 'read' | 'act',
  patterns: readonly string[],
): Omit<Rule, 'id'> | null {
  if (base === 'act') {
    return {
      outcome: 'allow',
      effects: [...listPlaceActEffects()],
      destinations: ['@owner', ...patterns],
      note: placeNotes.act,
    };
  }

  if (patterns.length === 0) {
    return null;
  }

  return base === 'blocked'
    ? { outcome: 'deny', destinations: [...patterns], note: placeNotes.blocked }
    : {
        outcome: 'allow',
        effects: [...placeReadEffects],
        destinations: [...patterns],
        note: placeNotes.read,
      };
}

interface Limits {
  readonly effects: Effect[];
  readonly destinations: string[];
}

// The entries that a broader entry at a higher level covers, so that the broader place rule would
// give them more than their own level did. Each asks for the effects that it would gain.
function collectLimits(places: readonly LeveledPlace[]): Limits | null {
  const effects = new Set<Effect>();
  const destinations = new Set<string>();

  for (const narrow of places) {
    const gained = collectGainedEffects(narrow, places);

    if (gained.length > 0) {
      destinations.add(toPlaceRulePattern(narrow.key));

      for (const effect of gained) {
        effects.add(effect);
      }
    }
  }

  if (destinations.size === 0) {
    return null;
  }

  return { effects: [...effects], destinations: [...destinations] };
}

function collectGainedEffects(narrow: LeveledPlace, places: readonly LeveledPlace[]): Effect[] {
  if (narrow.level !== 'known' && narrow.level !== 'read') {
    return [];
  }

  const ownEffects = narrow.level === 'read' ? placeReadEffects : [];

  const own = new Set<Effect>(ownEffects);
  const gained = new Set<Effect>();

  for (const broad of places) {
    if (broad === narrow || !isKeyInside(narrow.key, broad.key)) {
      continue;
    }

    for (const effect of listGrants(broad.level)) {
      if (!own.has(effect)) {
        gained.add(effect);
      }
    }
  }

  return [...gained];
}

// The effects that the place rule of a level allows at a place.
function listGrants(level: PlaceLevel): readonly Effect[] {
  if (level === 'act') {
    return listPlaceActEffects();
  }

  return level === 'read' ? placeReadEffects : [];
}

function buildBodyRule(
  base: 'blocked' | 'read' | 'act',
  scope: PlaceRuleScope,
  patterns: readonly string[],
): readonly BuiltPlaceRule[] {
  const rule = buildPlaceRuleBody(base, patterns);

  return rule === null ? [] : [{ id: toPlaceRuleID(base, scope), rule }];
}

interface DomainKey {
  readonly domain: string;
  readonly subdomains: boolean;
}

function isDomainInside(narrow: DomainKey, broad: DomainKey): boolean {
  if (narrow.domain === broad.domain) {
    return broad.subdomains || !narrow.subdomains;
  }

  return broad.subdomains && narrow.domain.endsWith(`.${broad.domain}`);
}

// Whether every destination that one key covers is covered by the other.
export function isKeyInside(narrow: PlaceKey, broad: PlaceKey): boolean {
  if (broad.kind === 'site') {
    return narrow.kind === 'site' && isDomainInside(narrow, broad);
  }

  if (broad.kind === 'mail_domain') {
    if (narrow.kind === 'mail_domain') {
      return isDomainInside(narrow, broad);
    }

    return (
      narrow.kind === 'address' &&
      isDomainInside(
        { domain: narrow.address.slice(narrow.address.lastIndexOf('@') + 1), subdomains: false },
        broad,
      )
    );
  }

  return false;
}
