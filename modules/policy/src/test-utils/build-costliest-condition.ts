import {
  maxConditionNodes,
  maxInputListElements,
  maxInputStringUnits,
} from '../condition/constants';
import type { RuleCall } from '../types';
import { buildBalancedCondition } from './build-balanced-condition';
import { buildRuleCall } from './build-rule-call';

// The parser counts 3 nodes in each term `definition.contains("m0")` and 4 in the wrapper
// `args.items.exists(item, …)`, and a balanced tree of n terms adds n - 1 operator nodes.
const nodesPerTerm = 3;
const wrapperNodes = 4;

export interface CostliestConditionOptions {
  // nodes past the node limit
  readonly extraNodes?: number;

  // UTF-16 units of text past the string budget
  readonly extraUnits?: number;

  // list elements past the list limit
  readonly extraItems?: number;
}

// The condition that scans the largest string once for each element of the longest list and each
// term that the node limit allows, with the call that carries them. With no option, each sits
// exactly at its limit. An option puts one dimension past its limit.
export function buildCostliestCondition(options: CostliestConditionOptions = {}): {
  readonly cel: string;
  readonly call: RuleCall;
} {
  const termCount = Math.floor((maxConditionNodes - wrapperNodes + 1) / (nodesPerTerm + 1));
  const termNodes = termCount * (nodesPerTerm + 1) - 1;

  // `!` in front of the whole condition adds one node and leaves each scan whole, so it pads the
  // condition to exactly the node limit
  const negations = '!'.repeat(
    maxConditionNodes - wrapperNodes - termNodes + (options.extraNodes ?? 0),
  );

  const terms = Array.from({ length: termCount }, (_, index) => `definition.contains("m${index}")`);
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

  const task = 'a'.repeat(maxInputStringUnits - otherUnits + (options.extraUnits ?? 0));

  return { cel, call: { ...base, task } };
}
