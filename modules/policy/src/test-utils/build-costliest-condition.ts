import {
  maxConditionNodes,
  maxConditionTextUnits,
  maxInputListElements,
  maxInputStringUnits,
} from '../condition/constants';
import type { ConditionResult } from '../condition/types';
import type { RuleCall } from '../types';
import { buildBalancedCondition } from './build-balanced-condition';
import { buildRuleCall } from './build-rule-call';

// The parser counts 5 nodes in each term `definition.lowerAscii().lowerAscii().contains("m0")` and
// 4 in the wrapper `args.items.exists(item, …)`. Timing found this term the costliest: lowerAscii
// copies the text, about 100 times as slowly when it is 2-byte, and no other function costs as much.
const nodesPerTerm = 5;
const wrapperNodes = 4;

export interface CostliestConditionOptions {
  readonly extraNodes?: number;
  readonly extraUnits?: number;
  readonly extraItems?: number;
}

// The condition that works the largest string once for each element of the longest list and each
// term the node limit allows, with its call and its result. With no option, each sits at its limit.
// An option puts one dimension past it.
export function buildCostliestCondition(options: CostliestConditionOptions = {}): {
  readonly cel: string;
  readonly call: RuleCall;
  readonly result: ConditionResult;
  readonly plainResult: ConditionResult;
} {
  const termCount = Math.floor((maxConditionNodes - wrapperNodes + 1) / (nodesPerTerm + 1));
  const termNodes = termCount * (nodesPerTerm + 1) - 1;

  // `!` in front of the whole condition adds one node and leaves each scan whole, so it pads the
  // condition to exactly the node limit
  const negations = '!'.repeat(
    maxConditionNodes - wrapperNodes - termNodes + (options.extraNodes ?? 0),
  );

  const terms = Array.from(
    { length: termCount },
    (_, index) => `definition.lowerAscii().lowerAscii().contains("m${index}")`,
  );

  const cel = `${negations}args.items.exists(item, ${buildBalancedCondition(terms, '||')})`;
  const items = Array.from({ length: maxInputListElements + (options.extraItems ?? 0) }, () => 1);
  const base = buildRuleCall({ args: { items } });

  // the tool, the effects, the destinations, the sources and the key `items` share the budget
  const otherUnits = [
    base.tool,
    ...base.effects,
    ...base.destinations,
    ...base.sources,
    'items',
  ].join('').length;

  const baseUnits = maxInputStringUnits - otherUnits;

  // each `İ` lowercases to 2 units, so this many take the lowercased text to exactly the limit on a
  // result, and the rest of the text stays 2-byte and keeps its length
  const expandingUnits = maxConditionTextUnits - baseUnits;
  const task = `${'İ'.repeat(expandingUnits)}${'Ａ'.repeat(baseUnits + (options.extraUnits ?? 0) - expandingUnits)}`;

  // over plain text no term matches, so the search over the items ends false, and each `!` turns
  // it over
  const plainResult: ConditionResult = { kind: negations.length % 2 === 1 ? 'true' : 'false' };
  const result: ConditionResult = { kind: 'error', code: 'condition_too_costly' };

  return { cel, call: { ...base, task }, result, plainResult };
}
