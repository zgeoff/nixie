import { match } from 'ts-pattern';
import type { WholeTask } from './types.ts';

// What a task was given, one line for each thing.
export function collectGivenLines(task: WholeTask): readonly string[] {
  const uses = Object.entries(task.limits.uses).map(([name, most]) => `${name} ${String(most)}`);

  const reports = match(task.reports)
    .with('wake', () => 'Its report starts a turn of the conversation')
    .with('next-turn', () => 'Its report waits for the next turn of the conversation')
    .with('none', () => 'Its report stays here')
    .exhaustive();

  const skills = task.skills === null ? 'every skill' : task.skills.join(', ') || 'none';

  const left = [
    ...(task.context.persona ? [] : ['the persona']),
    ...(task.context.memory ? [] : ['the pinned memory']),
  ];

  return [
    `Tools: ${task.actions === null ? 'everything a task may use' : task.actions.join(', ') || 'none'}`,
    `Places it may send to: ${task.places.join(', ') || 'none'}`,
    `Turns for each run: ${task.limits.turns === null ? 'the usual limit' : String(task.limits.turns)}`,
    `Dollars for each run: ${task.limits.dollars === null ? 'the usual limit' : `$${task.limits.dollars.toFixed(2)}`}`,
    ...(uses.length === 0 ? [] : [`Most uses in a run: ${uses.join(', ')}`]),
    `Model: ${task.model ?? 'the usual one'}`,
    `Skills: ${skills}`,
    `Connected accounts: ${task.accounts.join(', ') || 'none'}`,
    ...(left.length === 0 ? [] : [`It works without ${left.join(' and ')}`]),
    ...(task.ownNotes ? ["It may write the assistant's own notes about itself"] : []),
    reports,
  ];
}
