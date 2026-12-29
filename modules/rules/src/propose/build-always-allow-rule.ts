import type { Pin } from '@heynixie/kernel';
import { normalizeHost } from '../match/normalize-host.ts';
import { ruleBodySchema } from '../schema/rule-body-schema.ts';
import type { RuleBody, RuleCheck, RuledPlace, RuledUse } from '../types.ts';
import { pickFirstWords } from './pick-first-words.ts';

export interface AlwaysAllowFacts {
  readonly operation: string;
  readonly effects: readonly string[];
  readonly actorID: string;
  readonly input: unknown;

  // the top-level arguments the operation marks as free text, which no check pins; unmarked when
  // the operation marks none, so every argument may be free text
  readonly contentArgs: ReadonlySet<string> | 'unmarked';

  // every top-level argument the operation takes, given here or not
  readonly argumentNames: readonly string[];

  // how the operation has each argument pinned; exact for one it leaves out
  readonly pins: Readonly<Partial<Record<string, Pin>>>;

  // the arguments that a rule for several actions checks nothing of, because their values differ
  readonly differing?: ReadonlySet<string>;

  // whether the rule names the operation alone, such as for a connected server's tool or for an edit
  // of the instructions, so it covers any use of it
  readonly isNamedAlone: boolean;
  readonly destinations: readonly RuledPlace[];
  readonly contacts: readonly RuledPlace[] | 'any';
  readonly uses: readonly RuledUse[];
  readonly price?: number | null;
}

export type AlwaysAllowProposal =
  | { readonly kind: 'rule'; readonly body: RuleBody }
  | { readonly kind: 'none'; readonly reason: string };

// A rule reads * as any text, and a name that starts with @ as a list of places.
const UNPINNABLE_PLACE = /[\s*]|^@|^$/u;

// The rule "allow from now on" proposes. It holds the action to its arguments, places, things used and
// price, or gets no rule and a reason. One that names the operation alone holds it to neither.
export function buildAlwaysAllowRule(facts: AlwaysAllowFacts): AlwaysAllowProposal {
  if (facts.isNamedAlone) {
    return buildRule(facts, {});
  }

  const checks = pickChecks(facts);

  if (checks.kind === 'none') {
    return checks;
  }

  const places = pickPlaces(facts, checks.hasCommand);

  if (places === null) {
    return {
      kind: 'none',
      reason: 'it can contact any site, so a rule has no place to hold it to',
    };
  }

  if (checks.hasLooseArgument && !checks.hasCommand && facts.destinations.length === 0) {
    return {
      kind: 'none',
      reason: 'it names no place or command, so a rule would hold it to nothing',
    };
  }

  const listed = places === 'unnamed' ? [] : places;
  const unpinnable = listed.find((place) => UNPINNABLE_PLACE.test(place.id));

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

  const impact = {
    ...(typeof facts.price === 'number' ? { price: { atMost: facts.price } } : {}),
    ...(places === 'unnamed' ? {} : { destinations: buildDestinations(places) }),
  };

  return buildRule(facts, {
    ...(checks.checks.length === 0 ? {} : { checks: [...checks.checks] }),
    ...(uses.length === 0 ? {} : { uses }),
    ...(Object.keys(impact).length === 0 ? {} : { impact }),
  });
}

// The allow of this actor for these effects, held to what is given.
function buildRule(
  facts: AlwaysAllowFacts,
  held: Partial<Pick<RuleBody, 'checks' | 'uses' | 'impact'>>,
): AlwaysAllowProposal {
  const body = ruleBodySchema.safeParse({
    name: `always ${facts.operation}`,
    ruling: 'allow',
    effects: facts.effects.length === 0 ? [facts.operation] : [...facts.effects],
    actors: [facts.actorID],
    ...held,
  });

  return body.success
    ? { kind: 'rule', body: body.data }
    : { kind: 'none', reason: 'no rule can hold every value of it' };
}

type PickedChecks =
  | {
      readonly kind: 'checks';
      readonly checks: readonly RuleCheck[];

      // whether a check holds the action to a command's first words
      readonly hasCommand: boolean;

      // whether an argument may hold any value under the rule
      readonly hasLooseArgument: boolean;
    }
  | { readonly kind: 'none'; readonly reason: string };

// A check reads a dot in a name as a step into an object, and takes no other mark.
const CHECKED_ARGUMENT = /^[A-Za-z_]\w*$/u;

function pickChecks(facts: AlwaysAllowFacts): PickedChecks {
  const contentArgs = facts.contentArgs;

  if (contentArgs === 'unmarked') {
    return {
      kind: 'none',
      reason: `${facts.operation} marks none of its arguments as free text, so a rule can't tell which to pin`,
    };
  }

  const entries =
    typeof facts.input === 'object' && facts.input !== null ? Object.entries(facts.input) : [];

  const given = new Set(entries.map(([name]) => name));

  const isDiffering = (name: string): boolean => facts.differing?.has(name) === true;

  // An argument that this action left out would change a later one that gives it.
  const leftOut = facts.argumentNames.filter(
    (name) =>
      !given.has(name) &&
      !contentArgs.has(name) &&
      !isDiffering(name) &&
      facts.pins[name] !== 'any',
  );

  const checks: RuleCheck[] = leftOut.map((name) => ({ arg: name, op: 'left-out' }));
  let hasLooseArgument = false;

  for (const [name, value] of entries) {
    const pin = (Object.hasOwn(facts.pins, name) ? facts.pins[name] : undefined) ?? 'exact';

    if (contentArgs.has(name) || isDiffering(name)) {
      continue;
    }

    if (pin === 'any') {
      hasLooseArgument = true;
      continue;
    }

    if (pin === 'first-words') {
      const first = typeof value === 'string' ? pickFirstWords(value) : null;

      if (first === null) {
        return {
          kind: 'none',
          reason: `the argument ${name} is more than one plain command, so a rule can't hold it to its first words`,
        };
      }

      checks.push({ arg: name, op: 'first-words', value: first });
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

  const unnamed = checks.find((check) => !CHECKED_ARGUMENT.test(check.arg));

  if (unnamed !== undefined) {
    return { kind: 'none', reason: `no check can name the argument ${unnamed.arg}` };
  }

  return {
    kind: 'checks',
    checks: checks.toSorted((left, right) => Number(isLeftOut(left)) - Number(isLeftOut(right))),
    hasCommand: checks.some((check) => check.op === 'first-words'),
    hasLooseArgument,
  };
}

function isLeftOut(check: RuleCheck): boolean {
  return check.op === 'left-out';
}

// The places a rule must name to cover this action and no more, or null for one no list can cover.
// It names each contact beside whom the action reaches, so the same action through another provider
// asks. unnamed: a command that can contact any site is held to its first words alone.
function pickPlaces(
  facts: Pick<AlwaysAllowFacts, 'destinations' | 'contacts'>,
  hasCommand: boolean,
): readonly RuledPlace[] | 'unnamed' | null {
  const contacts = facts.contacts;

  // A list that names people covers an action that can contact any site, and one that names a site
  // never does.
  if (contacts === 'any') {
    if (!hasCommand || facts.destinations.some((place) => isSite(place))) {
      return null;
    }

    return facts.destinations.length === 0 ? 'unnamed' : facts.destinations;
  }

  const hosts = new Set(contacts.map((contact) => toHost(contact)));

  // One that a contact stands for already is left out, so the rule allows no other way to reach it.
  const unreached = facts.destinations.filter(
    (place) => place.kind !== 'host' || !hosts.has(toHost(place)),
  );

  return [...unreached, ...contacts];
}

function isSite(place: RuledPlace): boolean {
  return place.kind === 'host' || place.kind === 'origin';
}

function toHost(place: RuledPlace): string {
  const host = place.kind === 'origin' ? new URL(place.id).hostname : place.id;

  return normalizeHost(host);
}

type Destinations = NonNullable<NonNullable<RuleBody['impact']>['destinations']>;

function buildDestinations(places: readonly RuledPlace[]): Destinations {
  return places.length === 0 ? 'none' : buildEntries(places);
}

type Entry = Exclude<Destinations, 'none'>[number];

function buildEntries(places: readonly RuledPlace[]): Entry[] {
  const groups = Map.groupBy(places, (place) => JSON.stringify([place.kind, place.within]));

  return [...groups.values()].flatMap((group) => {
    const [first] = group;

    return first === undefined
      ? []
      : [
          {
            kind: first.kind,
            in: [...new Set(group.map((place) => place.id))],
            ...(first.within === undefined ? {} : { within: first.within }),
          },
        ];
  });
}
