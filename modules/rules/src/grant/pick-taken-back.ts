import { isDeepStrictEqual } from 'node:util';
import type { RuleBody } from '../types.ts';

export interface GrantedRule {
  // added: the card wrote the rule. excepted: it added the last except block to a rule of the user's.
  readonly change: 'added' | 'excepted';

  // the rule as the card left it, and as it stands now; null for one that can't be read
  readonly granted: RuleBody | null;
  readonly current: RuleBody | null;

  // whether nothing changed the rule since the card
  readonly isUnchanged: boolean;
}

export type TakenBack =
  | { readonly kind: 'retire' }
  | { readonly kind: 'edit'; readonly body: RuleBody }
  | { readonly kind: 'leave' };

// What the end of a grant takes back of one rule: only what the card added. A rule the user has
// changed since stays, and of the user's own rule only the added block goes, whatever the rule says by
// now. The block meets only actions of that subject's runs, so taking it out lets nothing more through.
export function pickTakenBack(rule: GrantedRule): TakenBack {
  if (rule.change === 'added') {
    return { kind: rule.isUnchanged ? 'retire' : 'leave' };
  }

  const current = rule.current;
  const added = rule.granted?.except?.at(-1);

  if (current === null || added === undefined) {
    return { kind: 'leave' };
  }

  const except = current.except ?? [];
  const index = except.findIndex((block) => isDeepStrictEqual(block, added));

  if (index === -1) {
    return { kind: 'leave' };
  }

  const { except: _except, ...body } = current;
  const kept = except.toSpliced(index, 1);

  return { kind: 'edit', body: kept.length === 0 ? body : { ...body, except: kept } };
}
