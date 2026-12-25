import type { RuleBody, StoredRule } from '../types.ts';

// A rule in force whose item ID is its name, so rules sort by name.
export function buildMockStoredRule(
  body: RuleBody,
  overrides: Partial<StoredRule> = {},
): StoredRule {
  return {
    item: { type: 'rules.rule', id: body.name },
    shortID: `u-${body.name}`,
    version: 1,
    atMs: 0,
    changedSeq: 0,
    writerID: 'owner',
    body,
    ...overrides,
  };
}
