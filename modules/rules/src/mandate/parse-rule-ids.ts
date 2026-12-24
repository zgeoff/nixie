import { z } from 'zod';

const ruleIDs = z.array(z.string());

// The rules a mandate wrote, in the order of its proposal, as its row holds them.
export function parseRuleIDs(stored: string): readonly string[] {
  return ruleIDs.parse(JSON.parse(stored));
}
