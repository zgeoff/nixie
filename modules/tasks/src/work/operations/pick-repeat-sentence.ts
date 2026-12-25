import { match } from 'ts-pattern';
import type { ChangedField } from '../definition/types.ts';

// What to tell a caller who creates a task again under the same name and brief: each part it gave that
// differs and stays as it was, or null when none does.
export function pickRepeatSentence(
  fields: readonly ChangedField[],
  isOngoingChanged: boolean,
): string | null {
  const parts = [
    ...(isOngoingChanged ? ['whether it is ongoing'] : []),
    ...fields.map((field) => nameField(field)),
  ];

  if (parts.length === 0) {
    return null;
  }

  // Whether a task is ongoing is fixed as it is made.
  const wayOn =
    isOngoingChanged && fields.length === 0
      ? 'To change that, stop the task with tasks_stop, then create it again.'
      : 'To change what a task was given, use tasks_change.';

  return `This task was already there, and this call did not change ${joinOr(parts)}. ${wayOn}`;
}

function nameField(field: ChangedField): string {
  return match(field)
    .with('brief', () => 'its brief')
    .with('when', () => 'what starts it')
    .with('actions', () => 'its tools')
    .with('places', () => 'its places')
    .with('persona', () => 'whether it reads the persona')
    .with('memory', () => 'whether it reads the memory')
    .with('turns', () => 'its limit of turns')
    .with('dollars', () => 'its dollar limit')
    .with('uses', () => 'its caps on tools')
    .with('report', () => 'how it reports')
    .with('model', () => 'its model')
    .with('skills', () => 'its skills')
    .with('accounts', () => 'its accounts')
    .with('ownNotes', () => 'whether it writes your own notes')
    .exhaustive();
}

function joinOr(parts: readonly string[]): string {
  const last = parts.at(-1) ?? '';

  return parts.length === 1 ? last : `${parts.slice(0, -1).join(', ')} or ${last}`;
}
