import { match } from 'ts-pattern';
import type { WholeTask } from './types.ts';

// What a task was given beside its brief, one line for each thing.
export function collectGivenLines(task: WholeTask): readonly string[] {
  const recipient =
    task.startedBy === null
      ? 'the conversation. If a forgotten task started this one, the report stays here.'
      : `${task.startedBy.name} while it is open. Otherwise the report stays here.`;

  const reports = match(task.reports)
    .with('wake', () => `Its report starts a turn of ${recipient}`)
    .with('next-turn', () => `Its report waits for the next turn of ${recipient}`)
    .with('none', () => 'Its report stays here')
    .exhaustive();

  const read = [
    ...(task.context.persona ? ['the persona'] : []),
    ...(task.context.memory ? ['the pinned memory'] : []),
  ];

  return [
    `What starts it: ${task.startsWhen ?? 'no trigger'}`,
    `Tools: ${task.actions === null ? 'everything a task may use' : task.actions.join(', ') || 'none'}`,
    `Places it may send to: ${task.places.join(', ') || 'none'}`,
    `Model: ${task.model ?? 'the usual one'}`,
    `Skills: ${task.skills.join(', ') || 'none'}`,
    `Connected accounts: ${task.accounts.join(', ') || 'none'}`,
    read.length === 0
      ? 'It reads neither the persona nor the pinned memory'
      : `It reads ${read.join(' and ')}`,
    ...(task.ownNotes ? ["It may write the assistant's own notes about itself"] : []),
    reports,
  ];
}
