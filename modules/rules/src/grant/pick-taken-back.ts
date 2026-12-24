import { isDeepStrictEqual } from 'node:util';
import type { RuleBody } from '../types.ts';

export interface GrantedRule {
  // added: the card wrote the rule. excepted: it added the last except blocks to a rule of the user's.
  readonly change: 'added' | 'excepted';
  readonly blocks: number;

  // the rule as the card left it, and as it stands now; null for one that can't be read
  readonly granted: RuleBody | null;
  readonly current: RuleBody | null;

  // whether nothing changed the rule since the card
  readonly isUnchanged: boolean;

  // Whether the task has ended, so that nothing acts for it any more.
  readonly isTaskOver: boolean;
}

// gone: nothing of the card is in the rule any more. leave: something of it is, and stays.
export type TakenBack =
  | { readonly kind: 'retire' }
  | { readonly kind: 'edit'; readonly body: RuleBody }
  | { readonly kind: 'gone' }
  | { readonly kind: 'leave' };

// What the end of a task, or an undo of its card, takes back of one rule: only what the card added, and
// nothing of an added rule that changed since. The blocks stay in a rule that you made an allow until
// the task is over, because the allow would then cover the task's actions.
export function pickTakenBack(rule: GrantedRule): TakenBack {
  if (rule.change === 'added') {
    return { kind: rule.isUnchanged ? 'retire' : 'leave' };
  }

  const current = rule.current;
  const granted = rule.granted?.except ?? [];
  const added = granted.slice(Math.max(0, granted.length - rule.blocks));

  if (current === null || added.length === 0) {
    return { kind: 'leave' };
  }

  const except = current.except ?? [];
  const kept = collectOthers(except, added);

  if (kept.length === except.length) {
    return { kind: 'gone' };
  }

  if (current.ruling === 'allow' && !rule.isTaskOver) {
    return { kind: 'leave' };
  }

  const { except: _except, ...body } = current;

  return { kind: 'edit', body: kept.length === 0 ? body : { ...body, except: kept } };
}

type ExceptBlocks = NonNullable<RuleBody['except']>;

// The blocks without one of each that the card added.
function collectOthers(except: ExceptBlocks, added: ExceptBlocks): ExceptBlocks {
  return added.reduce((others, block) => {
    const index = others.findIndex((other) => isDeepStrictEqual(other, block));

    return index === -1 ? others : others.toSpliced(index, 1);
  }, except);
}
