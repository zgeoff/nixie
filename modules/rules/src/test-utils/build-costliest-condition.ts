import {
  maxConditionNodes,
  maxInputListElements,
  maxInputStringUnits,
} from '../condition/constants.ts';
import type { ConditionInput, ConditionResult } from '../condition/types.ts';
import { buildBalancedCondition } from './build-balanced-condition.ts';
import { buildMockConditionInput } from './build-mock-condition-input.ts';

// The parser counts 5 nodes in each term `operation.lowerAscii().lowerAscii().contains("m0")`.
// Timing found it the costliest that the limits on work stop: lowerAscii copies the text, about 100
// times as slowly when it is 2-byte. A loop body reads only its element, so the terms sit outside any macro.
const nodesPerTerm = 5;

export interface CostliestConditionOptions {
  readonly extraNodes?: number;
  readonly extraUnits?: number;
  readonly extraItems?: number;
}

// The condition that works the largest string once for each term the node limit allows, over the
// call with the longest list, with its result. With no option, each sits at its limit.
// An option puts one dimension past it.
export function buildCostliestCondition(options: CostliestConditionOptions = {}): {
  readonly cel: string;
  readonly call: ConditionInput;
  readonly result: ConditionResult;
  readonly plainResult: ConditionResult;
} {
  const termCount = Math.floor((maxConditionNodes + 1) / (nodesPerTerm + 1));
  const termNodes = termCount * (nodesPerTerm + 1) - 1;

  // `!` in front of the whole condition adds one node and leaves each scan whole, so it pads the
  // condition to exactly the node limit
  const negations = '!'.repeat(maxConditionNodes - termNodes + (options.extraNodes ?? 0));

  const terms = Array.from(
    { length: termCount },
    (_, index) => `operation.lowerAscii().lowerAscii().contains("m${index}")`,
  );

  const cel = `${negations}${buildBalancedCondition(terms, '||')}`;
  const items = Array.from({ length: maxInputListElements + (options.extraItems ?? 0) }, () => 1);
  const base = buildMockConditionInput({ args: { items } });

  // the effects, the cause types, the actor, the destinations and the key `items` share the budget
  const otherUnits = [
    ...base.effects,
    ...base.cause,
    base.actor,
    ...base.destinations,
    'items',
  ].join('').length;

  const baseUnits = maxInputStringUnits - otherUnits;

  // each `İ` lowercases to 2 units, so this many take the lowercased text to exactly the limit on a
  // result, and the rest of the text stays 2-byte and keeps its length
  const expandingUnits = maxInputStringUnits - baseUnits;
  const operation = `${'İ'.repeat(expandingUnits)}${'Ａ'.repeat(baseUnits + (options.extraUnits ?? 0) - expandingUnits)}`;

  // over plain text no term matches, so the terms end false, and each `!` turns
  // it over
  const plainResult: ConditionResult = { kind: negations.length % 2 === 1 ? 'true' : 'false' };
  const result: ConditionResult = { kind: 'error', code: 'condition_too_costly' };

  return { cel, call: { ...base, operation }, result, plainResult };
}
