import { keepImplicitEffects } from '../change/keep-implicit-effects.ts';
import type { RuleBody, StoredRule } from '../types.ts';

export interface Draft {
  // the rule the draft would replace, by short ID; null for a new rule
  readonly rule: string | null;
  readonly body: RuleBody;
}

export interface DraftRules {
  readonly rules: readonly StoredRule[];
  readonly draft: StoredRule;
}

// The rules in force with the draft in place of the rule it edits, or beside them when it is new.
// Null when the draft names a rule that is not in force.
export function collectDraftRules(
  stored: readonly StoredRule[],
  draft: Draft,
  atMs: number,
): DraftRules | null {
  const replaced = draft.rule === null ? null : stored.find((rule) => rule.shortID === draft.rule);

  if (replaced === undefined) {
    return null;
  }

  const drafted: StoredRule = {
    item: replaced?.item ?? { type: 'rules.rule', id: 'draft' },
    shortID: replaced?.shortID ?? 'draft',
    version: (replaced?.version ?? 0) + 1,
    atMs,
    changedSeq: replaced?.changedSeq ?? 0,
    body: keepImplicitEffects(replaced?.body, draft.body),
  };

  return {
    rules: [...stored.filter((rule) => rule !== replaced), drafted],
    draft: drafted,
  };
}
