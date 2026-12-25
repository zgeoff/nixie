import { buildAlwaysAllowRule } from '../propose/build-always-allow-rule.ts';
import type { AlwaysAllowFacts } from '../propose/build-always-allow-rule.ts';
import type { OperationArguments, RuleBody, RuleCheck } from '../types.ts';
import type { KeptAnswer } from './types.ts';

export interface SuggestedRule {
  readonly body: RuleBody;

  // each argument that the rule checks nothing of, such as one whose values differ
  readonly anyArguments: readonly string[];
}

// The narrowest rule that covers each of these alike actions, or null when no rule can name what they
// did. The highest price is the most it may cost, and an unknown one leaves the price out.
export function buildSuggestedRule(
  kept: readonly KeptAnswer[],
  taken: OperationArguments,
): SuggestedRule | null {
  const bodies = kept.map((one) => buildOneRule(one, taken, new Set()));
  const [first] = kept;

  if (first === undefined || bodies.includes(null)) {
    return null;
  }

  const differing = collectDiffering(bodies.map((body) => body?.checks ?? []));
  const body = buildOneRule({ ...first, ...pickMostPrice(kept) }, taken, new Set(differing));

  if (body === null) {
    return null;
  }

  const checked = new Set((body.checks ?? []).map((check) => check.arg));

  return { body, anyArguments: taken.argumentNames.filter((name) => !checked.has(name)) };
}

function buildOneRule(
  kept: KeptAnswer,
  taken: OperationArguments,
  differing: ReadonlySet<string>,
): RuleBody | null {
  const facts: AlwaysAllowFacts = {
    operation: kept.operation,
    effects: kept.effects,
    actorID: kept.actor.id,
    input: kept.args,
    contentArgs: taken.contentArgs === null ? 'unmarked' : new Set(taken.contentArgs),
    argumentNames: taken.argumentNames,
    pins: taken.pins,
    differing,
    isBrought: taken.isBrought,
    destinations: kept.destinations,
    contacts: kept.contacts,
    uses: kept.uses,
    ...(kept.price === undefined ? {} : { price: kept.price }),
  };

  const offered = buildAlwaysAllowRule(facts);

  if (offered.kind === 'none') {
    return null;
  }

  return kept.causeTypes.length === 0
    ? offered.body
    : { ...offered.body, cause: [...kept.causeTypes] };
}

// The arguments that aren't under the same check in every rule.
function collectDiffering(checks: readonly (readonly RuleCheck[])[]): readonly string[] {
  const names = new Set(checks.flatMap((listed) => listed.map((check) => check.arg)));

  return [...names].filter((name) => {
    const forms = new Set(
      checks.map((listed) => JSON.stringify(listed.find((check) => check.arg === name))),
    );

    return forms.size > 1;
  });
}

function pickMostPrice(kept: readonly KeptAnswer[]): Pick<KeptAnswer, 'price'> {
  const prices = kept.flatMap((one) => (one.price === undefined ? [] : [one.price]));
  const known = prices.filter((price) => price !== null);

  if (known.length < prices.length) {
    return { price: null };
  }

  return known.length === 0 ? {} : { price: Math.max(...known) };
}
