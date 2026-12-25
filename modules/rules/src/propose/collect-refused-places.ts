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

export interface RefusedPlace {
  readonly place: string;

  // the tools that are refused there, or null for every tool of the task
  readonly tools: readonly string[] | null;
}

export interface RefusedPlaces {
  // each kind of which a deny refuses every place, with site for a host and an origin
  readonly kinds: readonly RefusedPlace[];

  // The lines of the task's places that a deny refuses, without what a kind above says already. A deny
  // of places that the task doesn't list names none.
  readonly lines: readonly RefusedPlace[];
}

// the ID of no real place, which only a rule for every place meets
const ANY_PLACE = '*';

// The places that a deny keeps from a task's tools, whatever you say to its card. A deny that ends some
// day is left out, because the yes would let the tool in from then on.
export function collectRefusedPlaces(input: RefusedPlacesInput): RefusedPlaces {
  const denies = input.rules.filter((rule) => isPlacesDeny(rule) && rule.expiresAtMs === undefined);

  const collectTools = (rules: readonly RuleBody[], place: RuledPlace): readonly string[] =>
    input.actions
      .filter((action) => rules.some((rule) => isMetBy(rule, buildReachingAction(action, place))))
      .map((action) => action.operation);

  const toRefused = (place: string, tools: ReadonlySet<string>): RefusedPlace => ({
    place,
    tools: input.actions.every((action) => tools.has(action.operation)) ? null : [...tools],
  });

  // An exception for some places leaves the kind open there, so such a deny refuses no whole kind.
  const wholeKinds = denies
    .filter((rule) => (rule.except ?? []).every((block) => block.impact === undefined))
    .flatMap((rule) =>
      collectWholeKinds(rule).map((kind) => ({
        kind: toShownKind(kind),
        tools: collectTools([rule], { kind, id: ANY_PLACE }),
      })),
    )
    .filter((one) => one.tools.length > 0);

  const byKind = new Map(
    [...Map.groupBy(wholeKinds, (one) => one.kind)].map(([kind, group]) => [
      kind,
      new Set(group.flatMap((one) => one.tools)),
    ]),
  );

  return {
    kinds: [...byKind].map(([kind, tools]) => toRefused(kind, tools)),
    lines: input.places.flatMap((listed) => {
      const tools = collectTools(denies, listed.place);
      const said = byKind.get(toShownKind(listed.place.kind));

      return tools.every((tool) => said?.has(tool) === true)
        ? []
        : [toRefused(listed.line, new Set(tools))];
    }),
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
