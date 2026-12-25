import type { InputOf } from '@heynixie/contract';
import type { TaskDraft } from './build-task-draft.ts';
import { buildTaskDraft } from './build-task-draft.ts';
import { NOTHING_WORD } from './constants.ts';
import type { WholeTask } from './types.ts';

type ChangeInput = InputOf<'tasks.change'>;

export type BuiltChange =
  | { readonly kind: 'change'; readonly input: ChangeInput }
  | { readonly kind: 'nothing' }
  | { readonly kind: 'wrong'; readonly sentence: string };

// The change that the form asks for: each field you edited, and no other, so a change made elsewhere
// meanwhile stays.
export function buildChangeInput(task: WholeTask, draft: TaskDraft): BuiltChange {
  const before = buildTaskDraft(task);
  const isWhenEdited = draft.startsOn !== before.startsOn || draft.match !== before.match;
  const when = isWhenEdited ? pickWhen(draft) : null;

  if (when !== null && 'wrong' in when) {
    return { kind: 'wrong', sentence: when.wrong };
  }

  const isContextEdited =
    draft.hasPersona !== before.hasPersona || draft.hasMemory !== before.hasMemory;

  const input: ChangeInput = {
    taskID: task.taskID,
    ...(draft.brief === before.brief ? {} : { brief: draft.brief.trim() }),
    ...(when === null ? {} : { when: when.value }),
    ...(draft.actions === before.actions ? {} : { actions: pickToolsOrAll(draft.actions) }),
    ...(draft.places === before.places ? {} : { places: collectNames(draft.places) }),
    ...(isContextEdited ? { context: { persona: draft.hasPersona, memory: draft.hasMemory } } : {}),
    ...(draft.report === before.report ? {} : { report: draft.report }),
    ...(draft.model === before.model ? {} : { model: draft.model.trim() || null }),
    ...(draft.skills === before.skills ? {} : { skills: collectNames(draft.skills) }),
    ...(draft.accounts === before.accounts ? {} : { accounts: collectNames(draft.accounts) }),
    ...(draft.hasOwnNotes === before.hasOwnNotes ? {} : { ownNotes: draft.hasOwnNotes }),
  };

  return Object.keys(input).length === 1 ? { kind: 'nothing' } : { kind: 'change', input };
}

type PickedWhen =
  | { readonly value: NonNullable<ChangeInput['when']> | null }
  | { readonly wrong: string };

function pickWhen(draft: TaskDraft): PickedWhen {
  const on = draft.startsOn.trim();

  if (on === '') {
    return { value: null };
  }

  try {
    const match: unknown = JSON.parse(draft.match);

    return { value: { on, match } };
  } catch {
    return { wrong: 'What the trigger matches must be JSON, such as {}.' };
  }
}

// An empty box gives every tool a task may use, and the word for nothing gives none.
function pickToolsOrAll(text: string): readonly string[] | null {
  const names = collectNames(text);

  if (names.length === 0) {
    return null;
  }

  return names.length === 1 && names[0] === NOTHING_WORD ? [] : names;
}

function collectNames(text: string): readonly string[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '');
}
