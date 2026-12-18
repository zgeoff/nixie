import type { SubjectRef } from '@heynixie/kernel';
import type { RuleBody, RuleCheck } from '../types.ts';

export interface AlwaysAllowFacts {
  readonly operation: string;
  readonly effects: readonly string[];
  readonly actorID: string;
  readonly input: unknown;

  // the top-level arguments the operation marks as free text, which no check pins; unmarked when
  // the operation marks none, so every argument may be free text
  readonly contentArgs: ReadonlySet<string> | 'unmarked';
  readonly destinations: readonly { readonly kind: string; readonly id: string }[];

  // the things this action used, which the rule then names
  readonly uses?: readonly SubjectRef[] | undefined;
  readonly price?: number | null | undefined;
}

export type AlwaysAllowProposal =
  | { readonly kind: 'rule'; readonly body: RuleBody }
  | { readonly kind: 'none'; readonly reason: string };

const UNPINNABLE_PLACE = /[\s*]/u;

// The rule "allow from now on" proposes: this operation's effects for this actor, an eq check for
// each argument that is not free text, and exactly the places this action reached. A part that
// can't be pinned gets no rule and a reason, so a yes never allows more than this action shows.
export function buildAlwaysAllowRule(facts: AlwaysAllowFacts): AlwaysAllowProposal {
  if (facts.contentArgs === 'unmarked') {
    return {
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

  const unpinnable = facts.destinations.find((place) => UNPINNABLE_PLACE.test(place.id));

  if (unpinnable !== undefined) {
    return { kind: 'none', reason: `the place ${unpinnable.id} can't be named exactly` };
  }

  if (facts.price === null) {
    return {
      kind: 'none',
      reason: 'nobody knows what it costs, so a rule has no price to hold to',
    };
  }

  const uses = facts.uses ?? [];
  const kinds = [...new Set(facts.destinations.map((place) => place.kind))];

  return {
    kind: 'rule',
    body: {
      name: `always ${facts.operation}`,
      ruling: 'allow',
      effects: facts.effects.length === 0 ? [facts.operation] : [...facts.effects],
      actors: [facts.actorID],
      ...(checks.length === 0 ? {} : { checks }),
      ...(uses.length === 0 ? {} : { uses: uses.map((ref) => ({ type: ref.type, in: [ref.id] })) }),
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
