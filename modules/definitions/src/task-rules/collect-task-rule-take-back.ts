import type { Rule } from '@heynixie/policy/rules';
import { pickRuleChange } from '@heynixie/policy/rules';

export interface HeldRule {
  readonly rule: Rule;
  readonly hash: string;
}

export interface TakeBackInput {
  readonly rules: readonly HeldRule[];
  readonly taskID: string;

  // the hash each allow rule had when an approval of the task's rules added it, by rule ID
  readonly addedAllows: ReadonlyMap<string, string>;
}

export interface TakeBackWrite {
  readonly ruleID: string;
  readonly before: Rule;

  // null removes the rule
  readonly after: Omit<Rule, 'id'> | null;
}

// Takes a task's rules back, only as narrowings: a deny rule, and a block on an allow rule, stay
// as they are, because removing a block from an allow rule widens it.
export function collectTaskRuleTakeBack(input: TakeBackInput): readonly TakeBackWrite[] {
  const writes = input.rules.flatMap((held): TakeBackWrite[] => {
    const rule = held.rule;

    if (rule.outcome === 'allow') {
      return input.addedAllows.get(rule.id) === held.hash
        ? [{ ruleID: rule.id, before: rule, after: null }]
        : [];
    }

    if (rule.outcome !== 'ask' || rule.except === undefined) {
      return [];
    }

    const kept = rule.except.filter((block) => !(block.tasks ?? []).includes(input.taskID));

    if (kept.length === rule.except.length) {
      return [];
    }

    const { id: _id, except: _except, ...body } = rule;
    const after = kept.length === 0 ? body : { ...body, except: kept };

    return [{ ruleID: rule.id, before: rule, after }];
  });

  return writes.filter((write) => isNarrowing(write));
}

function isNarrowing(write: TakeBackWrite): boolean {
  const after = write.after === null ? null : { ...write.after, id: write.ruleID };

  return pickRuleChange(write.before, after) === 'narrowing';
}
