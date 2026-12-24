import { isCovered } from '../choice/is-covered.ts';
import type { TaskDefinition } from '../state/stored-definition.ts';

type Given = Pick<TaskDefinition, 'actions' | 'accounts'>;

// Whether a task gets a tool or an account that it didn't have, so a yes to its old rules says nothing
// of what it may do now.
export function isWidened(before: Given, after: Given): boolean {
  const had = before.actions?.map((action) => action.name) ?? null;

  const hasMoreTools =
    had !== null &&
    (after.actions === null || after.actions.some((action) => !isCovered(had, action.name)));

  return (
    hasMoreTools ||
    after.accounts.some(
      (account) =>
        !before.accounts.some((kept) => kept.type === account.type && kept.id === account.id),
    )
  );
}
