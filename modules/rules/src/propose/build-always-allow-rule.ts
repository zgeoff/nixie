import { normalizeHost } from '../match/normalize-host.ts';
import type { RuleBody, RuleCheck, RuledPlace, RuledUse } from '../types.ts';

export interface AlwaysAllowFacts {
  readonly operation: string;
  readonly effects: readonly string[];
  readonly actorID: string;
  readonly input: unknown;

  // the top-level arguments the operation marks as free text, which no check pins; unmarked when
  // the operation marks none, so every argument may be free text
  readonly contentArgs: ReadonlySet<string> | 'unmarked';

  // a feature that another brought, such as a connected server's tools, whose rule names its effect
  // alone, because nobody marked which of its arguments are free text
  readonly isBrought: boolean;
  readonly destinations: readonly RuledPlace[];
  readonly contacts: readonly RuledPlace[] | 'any';
  readonly uses: readonly RuledUse[];
  readonly price?: number | null;
}

export type AlwaysAllowProposal =
  | { readonly kind: 'rule'; readonly body: RuleBody }
  | { readonly kind: 'none'; readonly reason: string };

const UNPINNABLE_PLACE = /[\s*]/u;

// The rule "allow from now on" proposes: this actor, an eq check on each argument not free text,
// exactly the places reached and things used, and the price as the most it may cost. A part that
// can't be pinned gets no rule and a reason, so a yes never allows more than this action shows.
export function buildAlwaysAllowRule(facts: AlwaysAllowFacts): AlwaysAllowProposal {
  if (facts.price === null) {
    return {
      kind: 'none',
      reason: 'nobody knows what it costs, so a rule has no price to hold to',
    };
  }

  const checks = pickChecks(facts);

  if (checks.kind === 'none') {
    return checks;
  }

  const places = pickPlaces(facts);

  if (places === null) {
    return {
      kind: 'none',
      reason: 'it can contact any site, so a rule has no place to hold it to',
    };
  }

  const unpinnable = places.find((place) => UNPINNABLE_PLACE.test(place.id));

  if (unpinnable !== undefined) {
    return { kind: 'none', reason: `the place ${unpinnable.id} can't be named exactly` };
  }

  const uses = facts.uses.flatMap((used) =>
    used.id === null ? [] : [{ type: used.type, in: [used.id] }],
  );

  const unnamed = facts.uses.find((used) => used.id === null);

  if (unnamed !== undefined) {
    return { kind: 'none', reason: `the ${unnamed.type} it uses has no ID yet for a rule to name` };
  }

  return {
    kind: 'rule',
    body: {
      name: `always ${facts.operation}`,
      ruling: 'allow',
      effects: facts.effects.length === 0 ? [facts.operation] : [...facts.effects],
      actors: [facts.actorID],
      ...(checks.checks.length === 0 ? {} : { checks: [...checks.checks] }),
      ...(uses.length === 0 ? {} : { uses }),
      impact: {
        ...(facts.price === undefined ? {} : { price: { atMost: facts.price } }),
        destinations: places.length === 0 ? 'none' : buildEntries(places),
      },
    },
  };
}

type PickedChecks =
  | { readonly kind: 'checks'; readonly checks: readonly RuleCheck[] }
  | { readonly kind: 'none'; readonly reason: string };

function pickChecks(facts: AlwaysAllowFacts): PickedChecks {
  if (facts.contentArgs === 'unmarked') {
    return facts.isBrought
      ? { kind: 'checks', checks: [] }
      : {
          kind: 'none',
          reason: `${facts.operation} marks none of its arguments as free text, so a rule can't tell which to pin`,
        };
  }

  const entries =
    typeof facts.input === 'object' && facts.input !== null ? Object.entries(facts.input) : [];

  const checks: RuleCheck[] = [];

  for (const [name, value] of entries) {
    if (facts.contentArgs.has(name)) {
      continue;
    }

    if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') {
      return {
        kind: 'none',
        reason: `the argument ${name} holds a list or an object, which no check can pin`,
      };
    }

    checks.push({ arg: name, op: 'eq', value });
  }

  return { kind: 'checks', checks };
}

// The places a rule must name to cover this action and no more, or null for one no list can cover.
// A rule that names people alone covers the action whatever it contacts, and one that names a site
// must name each way the action reaches it.
function pickPlaces(
  facts: Pick<AlwaysAllowFacts, 'destinations' | 'contacts'>,
): readonly RuledPlace[] | null {
  const contacts = facts.contacts;
  const people = facts.destinations.filter((place) => place.kind !== 'host');
  const sites = facts.destinations.filter((place) => place.kind === 'host');

  if (contacts === 'any') {
    return people.length > 0 && sites.length === 0 ? people : null;
  }

  if (sites.length === 0) {
    return people;
  }

  const hosts = new Set(contacts.map((contact) => toHost(contact)));

  // One that a contact stands for already is left out, so the rule allows no other way to reach it.
  return [...people, ...sites.filter((site) => !hosts.has(toHost(site))), ...contacts];
}

function toHost(place: RuledPlace): string {
  const host = place.kind === 'origin' ? new URL(place.id).hostname : place.id;

  return normalizeHost(host);
}

type Entry = Exclude<NonNullable<NonNullable<RuleBody['impact']>['destinations']>, 'none'>[number];

function buildEntries(places: readonly RuledPlace[]): Entry[] {
  const groups = Map.groupBy(places, (place) => JSON.stringify([place.kind, place.within]));

  return [...groups.values()].flatMap((group) => {
    const [first] = group;

    return first === undefined
      ? []
      : [
          {
            kind: first.kind,
            in: group.map((place) => place.id),
            ...(first.within === undefined ? {} : { within: first.within }),
          },
        ];
  });
}
