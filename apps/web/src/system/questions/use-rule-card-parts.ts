import type { RuleCardParts } from '../modules/types.ts';
import { useWebModules } from '../modules/use-web-modules.ts';

// What the module that owns the rules shows on a card, or null when this distribution has none.
export function useRuleCardParts(): RuleCardParts<string> | null {
  const owner = useWebModules().find((module) => module.ruleCardParts !== undefined);

  return owner?.ruleCardParts ?? null;
}
