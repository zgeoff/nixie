import { isDeepStrictEqual } from 'node:util';
import type { MatchFields } from '../types.ts';

// Whether the narrow fields are the wide ones with values taken from the effects, from the places or
// from the things used, and nothing else changed. isAllow: the fields are an allow's, which covers an
// action only when everything about it is listed.
export function isNarrowerMatch(narrow: MatchFields, wide: MatchFields, isAllow: boolean): boolean {
  return (
    isDeepStrictEqual(toOtherFields(narrow), toOtherFields(wide)) &&
    isFewer(narrow.effects, wide.effects, (left, right) => left === right) &&
    isFewerPlaces(narrow.impact?.destinations, wide.impact?.destinations, isAllow) &&
    isFewerUses(narrow.uses, wide.uses, isAllow)
  );
}

// A field that is there on one side alone reads as another change.
function toOtherFields(fields: MatchFields) {
  const { effects: _effects, uses: _uses, impact, ...rest } = fields;

  if (impact === undefined) {
    return { ...rest, impact: null };
  }

  const { destinations: _destinations, ...others } = impact;

  return { ...rest, impact: others };
}

// A list left out matches everything, so a list on one side alone is no taken value.
function isFewer<Item>(
  narrow: readonly Item[] | undefined,
  wide: readonly Item[] | undefined,
  isWithin: (narrow: Item, wide: Item) => boolean,
): boolean {
  if (narrow === undefined || wide === undefined) {
    return narrow === wide;
  }

  return narrow.every((item) => wide.some((other) => isWithin(item, other)));
}

type Destinations = NonNullable<NonNullable<MatchFields['impact']>['destinations']>;

function isFewerPlaces(
  narrow: Destinations | undefined,
  wide: Destinations | undefined,
  isAllow: boolean,
): boolean {
  if (narrow === undefined || wide === undefined || narrow === 'none' || wide === 'none') {
    return narrow === wide;
  }

  // An allow that names no site says nothing of the sites an action contacts.
  const keepsSites = !isAllow || hasSite(narrow) || !hasSite(wide);

  return (
    keepsSites &&
    isFewer(
      narrow,
      wide,
      (left, right) =>
        left.kind === right.kind &&
        left.within === right.within &&
        isFewer(left.in, right.in, (place, other) => place === other),
    )
  );
}

type PlaceEntry = Exclude<Destinations, 'none'>[number];

function hasSite(entries: readonly PlaceEntry[]): boolean {
  return entries.some((entry) => entry.kind === 'host' || entry.kind === 'origin');
}

type UsedEntry = NonNullable<MatchFields['uses']>[number];

// An allow ignores a thing of a type it doesn't name, so each type has to stay.
function isFewerUses(
  narrow: readonly UsedEntry[] | undefined,
  wide: readonly UsedEntry[] | undefined,
  isAllow: boolean,
): boolean {
  const isWithin = (left: UsedEntry, right: UsedEntry): boolean =>
    left.type === right.type && isFewer(left.in, right.in, (thing, other) => thing === other);

  return (
    isFewer(narrow, wide, isWithin) &&
    (!isAllow ||
      (wide ?? []).every((entry) => (narrow ?? []).some((left) => left.type === entry.type)))
  );
}
