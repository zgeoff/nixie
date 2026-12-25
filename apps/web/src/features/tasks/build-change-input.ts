import type { InputOf } from '@heynixie/contract';
import type { TaskDraft } from './build-task-draft.ts';
import { buildTaskDraft } from './build-task-draft.ts';
import { NOTHING_WORD } from './constants.ts';
import { parseMeterText } from './parse-meter-text.ts';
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
  const limits = pickLimits(before, draft);
  const wrong = [when, limits].find((field) => field !== null && 'wrong' in field);

  if (wrong !== undefined && wrong !== null && 'wrong' in wrong) {
    return { kind: 'wrong', sentence: wrong.wrong };
  }

  const isContextEdited =
    draft.hasPersona !== before.hasPersona || draft.hasMemory !== before.hasMemory;

  const input: ChangeInput = {
    taskID: task.taskID,
    ...(draft.brief === before.brief ? {} : { brief: draft.brief.trim() }),
    ...(when !== null && 'value' in when ? { when: when.value } : {}),
    ...(draft.actions === before.actions ? {} : { actions: pickNamesOrAll(draft.actions) }),
    ...(draft.places === before.places ? {} : { places: collectNames(draft.places) }),
    ...(isContextEdited ? { context: { persona: draft.hasPersona, memory: draft.hasMemory } } : {}),
    ...('value' in limits && limits.value !== null ? { limits: limits.value } : {}),
    ...(draft.report === before.report ? {} : { report: draft.report }),
    ...(draft.model === before.model ? {} : { model: draft.model.trim() || null }),
    ...(draft.skills === before.skills ? {} : { skills: pickNamesOrAll(draft.skills) }),
    ...(draft.accounts === before.accounts ? {} : { accounts: collectNames(draft.accounts) }),
    ...(draft.hasOwnNotes === before.hasOwnNotes ? {} : { ownNotes: draft.hasOwnNotes }),
  };

  return Object.keys(input).length === 1 ? { kind: 'nothing' } : { kind: 'change', input };
}

type Field<Value> = { readonly value: Value } | { readonly wrong: string };

function pickWhen(draft: TaskDraft): Field<NonNullable<ChangeInput['when']> | null> {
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

type Limits = NonNullable<ChangeInput['limits']>;

function pickLimits(before: TaskDraft, draft: TaskDraft): Field<Limits | null> {
  const turns = parseMeterText('turns', draft.turns);
  const dollars = parseMeterText('dollars', draft.dollars);

  if (turns === 'wrong' || dollars === 'wrong') {
    return { wrong: 'A limit is a number above 0, or nothing. Turns have no decimals.' };
  }

  const uses = pickUses(draft.uses);

  if ('wrong' in uses) {
    return uses;
  }

  const limits: Limits = {
    ...(draft.turns === before.turns ? {} : { turns }),
    ...(draft.dollars === before.dollars ? {} : { dollars }),
    ...(draft.uses === before.uses ? {} : { uses: uses.value }),
  };

  return { value: Object.keys(limits).length === 0 ? null : limits };
}

function pickUses(text: string): Field<Readonly<Record<string, number>> | null> {
  const caps: (readonly [string, number])[] = [];

  for (const line of collectNames(text)) {
    const found = /^(?<name>[^:\s]+):\s*(?<most>\d{1,9})$/u.exec(line);
    const name = found?.groups?.['name'];
    const most = Number(found?.groups?.['most'] ?? 0);

    if (name === undefined || most === 0) {
      return { wrong: 'Write each cap on a line of its own, such as notebook_write: 5.' };
    }

    caps.push([name, most]);
  }

  return { value: caps.length === 0 ? null : Object.fromEntries(caps) };
}

function collectNames(text: string): readonly string[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '');
}

// An empty box gives everything a task may use, and the word for nothing gives nothing.
function pickNamesOrAll(text: string): readonly string[] | null {
  const names = collectNames(text);

  if (names.length === 0) {
    return null;
  }

  return names.length === 1 && names[0] === NOTHING_WORD ? [] : names;
}
