import type { RuleBody, RuleCheck, RuledUse } from '../types.ts';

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
  readonly destinations: readonly { readonly kind: string; readonly id: string }[];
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

  const unpinnable = facts.destinations.find((place) => UNPINNABLE_PLACE.test(place.id));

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

  const kinds = [...new Set(facts.destinations.map((place) => place.kind))];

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
        destinations:
          kinds.length === 0
            ? 'none'
            : kinds.map((kind) => ({
                kind,
                in: facts.destinations
                  .filter((place) => place.kind === kind)
                  .map((place) => place.id),
              })),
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
