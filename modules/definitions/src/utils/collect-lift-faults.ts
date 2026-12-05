import { featureBudgets } from '@heynixie/policy/budget';
import type { Rule } from '@heynixie/policy/rules';

// One fault for each rule whose lift names a budget that a feature keeps and does not list now,
// such as the budget of an item the feature never held. A rule is named by its place, from 1. A
// lift of any other budget is left to the seed, which reads the budget files.
export function collectLiftFaults(rules: readonly Pick<Rule, 'lift'>[]): readonly string[] {
  const prefixes = featureBudgets.listReservedPrefixes();

  const listed = new Set(featureBudgets.list().map((budget) => budget.id));

  return rules.flatMap((rule, index) => {
    const budget = rule.lift?.budget;

    if (
      budget === undefined ||
      listed.has(budget) ||
      !prefixes.some((prefix) => budget.startsWith(prefix))
    ) {
      return [];
    }

    return [`rules.${index + 1}.lift.budget: no budget ${budget} exists`];
  });
}
