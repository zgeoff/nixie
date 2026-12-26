import type { WeekCount } from './read-week-count.ts';

// The line speaks to the conversation, so "you" is the conversation.
export function renderWeekLine(count: WeekCount): string {
  const keepers = [
    ...(count.byConversation > 0 ? [`${String(count.byConversation)} by you`] : []),
    ...(count.byTasks > 0
      ? [
          `${String(count.byTasks)} by ${count.byTasks === 1 ? 'another of your tasks' : 'your other tasks'}`,
        ]
      : []),
  ];

  const split = keepers.length === 0 ? '' : ` (${keepers.join(', ')})`;
  const verb = count.waitingForReflection === 1 ? 'is' : 'are';

  const waiting =
    count.waitingForReflection === 0
      ? ''
      : ` ${String(count.waitingForReflection)} ${verb} waiting for a reflection.`;

  return `Moments kept this week: ${String(count.total)}${split}.${waiting}`;
}
