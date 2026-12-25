import { match } from 'ts-pattern';
import { toAccountNames } from '../choice/to-account-names.ts';
import { SETTING_LABELS } from '../definition/constants.ts';
import type { TaskDefinition } from '../state/stored-definition.ts';
import type { TaskAccount, TaskSetting } from '../types.ts';

const FIELDS = ['turns', 'dollars', 'uses', 'skills', 'accounts'] as const;

// The limits, caps, skills and accounts that a card shows: those a task has, and those a change would
// alter, each as it was and as it will be. before is null for a first card.
export function collectGrantSettings(
  before: TaskDefinition | null,
  after: TaskDefinition,
  accounts: readonly TaskAccount[],
): readonly TaskSetting[] {
  return FIELDS.flatMap((field) => {
    const lines = toLines(after, field, accounts);
    const earlier = before === null ? lines : toLines(before, field, accounts);
    const isChanged = JSON.stringify(earlier) !== JSON.stringify(lines);

    return !isChanged && lines.length === 0
      ? []
      : [{ label: SETTING_LABELS[field], before: isChanged ? earlier : null, after: lines }];
  });
}

// None for a limit that the task leaves to the default, and for caps and accounts that it has none of.
function toLines(
  definition: TaskDefinition,
  field: (typeof FIELDS)[number],
  accounts: readonly TaskAccount[],
): readonly string[] {
  return match(field)
    .with('turns', () => toLine(definition.limits.turns))
    .with('dollars', () => toLine(definition.limits.dollars))
    .with('uses', () =>
      Object.entries(definition.limits.uses).map(
        ([operation, most]) => `${operation}: ${String(most)}`,
      ),
    )
    .with('skills', () => definition.skills ?? ['Every skill'])
    .with('accounts', () => toAccountNames(definition.accounts, accounts))
    .exhaustive();
}

function toLine(limit: number | null): readonly string[] {
  return limit === null ? [] : [String(limit)];
}
