import { PLACE_LIST_NAME } from '../constants.ts';
import { isPlacesMatch } from '../match/is-places-match.ts';
import { isSiteKind } from '../match/is-site-kind.ts';
import { pickFixedMatch } from '../match/pick-fixed-match.ts';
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

// A temporary deny or one that catches only some calls can still stop a tool at a listed place.
export function collectRefusedPlaces(
  input: RefusedPlacesInput,
): RefusedPlaces & { readonly mayRefuse: readonly string[] } {
  const denies = input.rules.filter(isPlacesDeny);

  const mayRefuse = new Set<string>();

  const collectTools = (
    rules: readonly RuleBody[],
    place: RuledPlace,
    possible?: Set<string>,
  ): readonly string[] =>
    input.actions.flatMap((action) => {
      const reaching = buildReachingAction(action, place);
      const matches = rules.map((rule) => ({ rule, result: pickFixedMatch(rule, reaching) }));

      if (
        matches.some(
          (one) =>
            one.result === 'match' &&
            one.rule.expiresAtMs === undefined &&
            action.effects.every((effect) => isMetBy(one.rule, { ...reaching, effects: [effect] })),
        )
      ) {
        return [action.operation];
      }

      if (
        possible !== undefined &&
        matches.some(
          (one) =>
            one.result !== 'miss' ||
            (place.id.includes('*') && isPartlyDenied(one.rule, action, place)),
        )
      ) {
        possible.add(action.operation);
      }

      return [];
    });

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

  const lines = input.places.flatMap((listed) => {
    const tools = collectTools(denies, listed.place, mayRefuse);
    const said = byKind.get(toShownKind(listed.place.kind));

    return tools.every((tool) => said?.has(tool) === true)
      ? []
      : [toRefused(listed.line, new Set(tools))];
  });

  return {
    kinds: [...byKind].map(([kind, tools]) => toRefused(kind, tools)),
    lines,
    mayRefuse: [...mayRefuse],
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

function isPartlyDenied(rule: RuleBody, action: RuledAction, pattern: RuledPlace): boolean {
  const destinations = rule.impact?.destinations;

  if (destinations === undefined || destinations === 'none') {
    return false;
  }

  const reach = [{ kind: pattern.kind, in: [pattern.id] }];

  return destinations.some((entry) =>
    (entry.in ?? []).some((id) => {
      if (PLACE_LIST_NAME.test(id)) {
        const member = { ...pattern, lists: [{ name: id, sinceSeq: 0 }] };

        return isMetBy(rule, buildReachingAction(action, member));
      }

      const reaching = buildReachingAction(action, { kind: entry.kind, id });

      return isPlacesMatch(reach, reaching.impact, true) && isMetBy(rule, reaching);
    }),
  );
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
