import { NOTHING_WORD } from './constants.ts';
import type { WholeTask } from './types.ts';

// What the change form holds while you edit it, as text and ticks.
export interface TaskDraft {
  readonly brief: string;
  readonly startsOn: string;
  readonly match: string;
  readonly actions: string;
  readonly places: string;
  readonly turns: string;
  readonly dollars: string;
  readonly uses: string;
  readonly report: 'wake' | 'next-turn' | 'none';
  readonly model: string;
  readonly skills: string;
  readonly accounts: string;
  readonly hasOwnNotes: boolean;
  readonly hasPersona: boolean;
  readonly hasMemory: boolean;
}

// The form as the task is now. A list has one name on each line. An empty box means everything, so a list
// with nothing in it says so in a word.
export function buildTaskDraft(task: WholeTask): TaskDraft {
  return {
    brief: task.brief ?? '',
    startsOn: task.when?.on ?? '',
    match: task.when === null ? '' : JSON.stringify(task.when.match, null, 2),
    actions: toLines(task.actions),
    places: task.places.join('\n'),
    turns: task.limits.turns === null ? '' : String(task.limits.turns),
    dollars: task.limits.dollars === null ? '' : String(task.limits.dollars),
    uses: Object.entries(task.limits.uses)
      .map(([name, most]) => `${name}: ${String(most)}`)
      .join('\n'),
    report: task.reports,
    model: task.model ?? '',
    skills: toLines(task.skills),
    accounts: task.accounts.join('\n'),
    hasOwnNotes: task.ownNotes,
    hasPersona: task.context.persona,
    hasMemory: task.context.memory,
  };
}

function toLines(names: readonly string[] | null): string {
  if (names === null) {
    return '';
  }

  return names.length === 0 ? NOTHING_WORD : names.join('\n');
}
