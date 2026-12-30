import type { EndedAction } from '@heynixie/kernel';

// What the actions of a call came to, such as "2 reminders.set ended as done", for a report with no
// summary. It holds no word of theirs.
export function countActions(
  actions: readonly Pick<EndedAction, 'operation' | 'state'>[],
): readonly string[] {
  const counts = new Map<string, number>();

  for (const action of actions) {
    const key = `${action.operation} ended as ${action.state}`;

    counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  return [...counts].map(([key, count]) => `${String(count)} ${key}`);
}
