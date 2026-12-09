import { buildRenamedCondition } from '@heynixie/db/migration';
import type { OldRuleRow } from './build-old-rule-row';
import { toCanonical } from './build-old-rule-row';

// The row the release before the names tasks and task wrote for a rule: definitions in place of
// tasks, and a condition that reads the variable definition in place of task. A rule with neither
// has no old row.
export function buildRetiredRuleRow(form: Record<string, unknown>): OldRuleRow | null {
  const cel = form['cel'];
  const oldCel = typeof cel === 'string' ? buildRenamedCondition(cel, 'task', 'definition') : cel;

  if (!('tasks' in form) && oldCel === cel) {
    return null;
  }

  const old = Object.fromEntries(
    Object.entries(form).map(([key, value]): [string, unknown] => {
      if (key === 'tasks') {
        return ['definitions', value];
      }

      return key === 'cel' ? [key, oldCel] : [key, value];
    }),
  );

  const hasher = new Bun.CryptoHasher('sha256');

  hasher.update(toCanonical(old));

  return { hash: hasher.digest('hex'), form: old };
}
