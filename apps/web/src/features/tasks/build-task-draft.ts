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
  readonly report: 'wake' | 'next-turn' | 'none';
  readonly model: string;
  readonly skills: string;
  readonly accounts: string;
  readonly hasOwnNotes: boolean;
  readonly hasPersona: boolean;
  readonly hasMemory: boolean;
}

// The form as the task is now. A list has one name on each line. An empty box of tools means every
// tool, so a list with no tool in it says so in a word.
export function buildTaskDraft(task: WholeTask): TaskDraft {
  return {
    brief: task.brief ?? '',
    startsOn: task.when?.on ?? '',
    match: task.when === null ? '' : JSON.stringify(task.when.match, null, 2),
    actions: task.actions?.length === 0 ? NOTHING_WORD : (task.actions ?? []).join('\n'),
    places: task.places.join('\n'),
    turns: task.limits.turns === null ? '' : String(task.limits.turns),
    dollars: task.limits.dollars === null ? '' : String(task.limits.dollars),
    report: task.reports,
    model: task.model ?? '',
    skills: task.skills.join('\n'),
    accounts: task.accounts.join('\n'),
    hasOwnNotes: task.ownNotes,
    hasPersona: task.context.persona,
    hasMemory: task.context.memory,
  };
}
