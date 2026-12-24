import { isSiteKind } from '../match/is-site-kind.ts';
import type { RuleBody, RuledAction, RuledPlace } from '../types.ts';
import { isMetBy } from './is-met-by.ts';
import { isPlacesDeny } from './is-places-deny.ts';

interface ListedPlace {
  // as the task lists it
  readonly line: string;
  readonly place: RuledPlace;
}

interface RefusedPlacesInput {
  readonly rules: readonly RuleBody[];

  // a run's action for each of the task's operations, which reaches no place
  readonly actions: readonly RuledAction[];
  readonly places: readonly ListedPlace[];
}

export interface RefusedPlaces {
  // each kind of which a deny refuses every place, with site for a host and an origin
  readonly kinds: readonly string[];

  // The lines of the task's places that a deny refuses, without those of a kind above. A deny of places
  // that the task doesn't list names none.
  readonly lines: readonly string[];
}

// the ID of no real place, which only a rule for every place meets
const ANY_PLACE = '*';

// The places that a deny keeps from a task's tools, whatever you say to its card.
export function collectRefusedPlaces(input: RefusedPlacesInput): RefusedPlaces {
  const denies = input.rules.filter((rule) => isPlacesDeny(rule));

  const isRefused = (rule: RuleBody, place: RuledPlace) =>
    input.actions.some((action) => isMetBy(rule, buildReachingAction(action, place)));

  // An exception for some places leaves the kind open there, so such a deny refuses no whole kind.
  const wholeKinds = denies
    .filter((rule) => (rule.except ?? []).every((block) => block.impact === undefined))
    .flatMap((rule) =>
      collectWholeKinds(rule)
        .filter((kind) => isRefused(rule, { kind, id: ANY_PLACE }))
        .map((kind) => toShownKind(kind)),
    );

  const kinds = [...new Set(wholeKinds)];

  return {
    kinds,
    lines: input.places
      .filter((listed) => !kinds.includes(toShownKind(listed.place.kind)))
      .filter((listed) => denies.some((rule) => isRefused(rule, listed.place)))
      .map((listed) => listed.line),
  };
}

function buildReachingAction(action: RuledAction, place: RuledPlace): RuledAction {
  return {
    ...action,
    impact: {
      ...action.impact,
      destinations: [place],
      contacts: isSiteKind(place.kind) ? [place] : [],
    },
  };
}

function collectWholeKinds(rule: RuleBody): string[] {
  const destinations = rule.impact?.destinations;

  return destinations === undefined || destinations === 'none'
    ? []
    : destinations
        .filter(
          (entry) =>
            entry.within === undefined && (entry.in === undefined || entry.in.includes(ANY_PLACE)),
        )
        .map((entry) => entry.kind);
}

function toShownKind(kind: string): string {
  return isSiteKind(kind) ? 'site' : kind;
}
