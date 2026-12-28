import { isDeepStrictEqual } from 'node:util';
import type { MatchFields, RuleBody } from '../types.ts';
import { collectWiderPlaces } from './collect-wider-places.ts';
import { joinPlaceEntries } from './join-place-entries.ts';
import { pickTakenBack } from './pick-taken-back.ts';
import type { GrantedRule } from './pick-taken-back.ts';
import { toPlaceEntry } from './to-place-entry.ts';

export interface TrimmedRule extends Pick<
  GrantedRule,
  'change' | 'blocks' | 'granted' | 'current' | 'isUnchanged' | 'leftFor'
> {
  // what the subject has now: the effects of its tools, and its places
  readonly effects: ReadonlySet<string>;
  readonly places: readonly string[];
}

export type Trimmed =
  | { readonly kind: 'leave' }
  | { readonly kind: 'retire' }

  // blocks: how many except blocks of the card stand at the end of the body
  | {
      readonly kind: 'edit';
      readonly body: RuleBody;
      readonly blocks: number;

      // whether you changed another block of the card since
      readonly leavesSome: boolean;
    };

// What stays of one rule of a grant's card once the subject has fewer tools or places. It never adds
// any. An added rule that you changed since stays, and so does an ask rule that you made an allow,
// because without the exception it would cover the subject.
export function pickTrimmed(
  rule: TrimmedRule,
  earlier: readonly Pick<TrimmedRule, 'effects' | 'places'>[] = [],
): Trimmed {
  const current = rule.current;

  if (current === null) {
    return { kind: 'leave' };
  }

  if (rule.change === 'added') {
    if (!rule.isUnchanged) {
      return { kind: 'leave' };
    }

    const fields = trimFields(current, rule, earlier);

    if (fields === null) {
      return { kind: 'retire' };
    }

    return isDeepStrictEqual(fields, current)
      ? { kind: 'leave' }
      : { kind: 'edit', body: { ...current, ...fields }, blocks: 0, leavesSome: false };
  }

  if (current.ruling === 'allow') {
    return { kind: 'leave' };
  }

  const granted = rule.granted?.except ?? [];
  const added = granted.slice(Math.max(0, granted.length - rule.blocks));
  const others = [...(current.except ?? [])];

  const standing = added.filter((block) => {
    const index = others.findIndex((other) => isDeepStrictEqual(other, block));

    // you changed one that isn't there
    if (index === -1) {
      return false;
    }

    others.splice(index, 1);

    return true;
  });

  const kept = standing
    .map((block) => trimFields(block, rule, earlier))
    .filter((block) => block !== null);

  if (isDeepStrictEqual(kept, standing)) {
    return { kind: 'leave' };
  }

  const except = [...others, ...kept];
  const { except: _except, ...body } = current;

  return {
    kind: 'edit',
    body: except.length === 0 ? body : { ...body, except },
    blocks: kept.length,
    leavesSome: hasChangedOne({ ...rule, isOver: true }),
  };
}

// The fields with only the effects and places the subject still has, or null when none is left.
function trimFields<Fields extends MatchFields>(
  fields: Fields,
  rule: TrimmedRule,
  earlier: readonly Pick<TrimmedRule, 'effects' | 'places'>[],
): Fields | null {
  return [...earlier, rule].reduce<Fields | null>(
    (left, change) => (left === null ? null : pickKeptFields(left, change)),
    fields,
  );
}

function pickKeptFields<Fields extends MatchFields>(
  fields: Fields,
  rule: Pick<TrimmedRule, 'effects' | 'places'>,
): Fields | null {
  const effects = (fields.effects ?? []).filter((effect) => rule.effects.has(effect));
  const destinations = fields.impact?.destinations;

  if (effects.length === 0 || destinations === undefined) {
    return null;
  }

  if (destinations === 'none') {
    return { ...fields, effects };
  }

  const had = destinations.flatMap((entry) =>
    entry.in === undefined ? [entry.kind] : entry.in.map((id) => `${entry.kind} ${id}`),
  );

  const lost = new Set(collectWiderPlaces(had, rule.places));

  if (lost.size === 0) {
    return { ...fields, effects };
  }

  const kept = had.filter((place) => !lost.has(place));
  const candidates = collectWiderPlaces(rule.places, kept);

  const wider = new Set(collectWiderPlaces(candidates, had));

  const left = [...kept, ...candidates.filter((place) => !wider.has(place))];

  return left.length === 0
    ? null
    : {
        ...fields,
        effects,
        impact: {
          ...fields.impact,
          destinations: joinPlaceEntries(left.map((place) => toPlaceEntry(place))),
        },
      };
}

function hasChangedOne(rule: GrantedRule): boolean {
  const picked = pickTakenBack(rule);

  return picked.kind === 'edit' ? picked.leavesSome : picked.kind === 'leave';
}
