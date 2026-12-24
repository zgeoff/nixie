import type { QuestionField } from './types.ts';

const MOST_SHOWN = 5;

// The items of a line that its feature marks as a list, when a card shouldn't show them all at once, or
// null for any other line. Text that only looks like a list stays in full, because whoever asks for the
// action can write such text to hide what it does.
export function pickListItems(field: QuestionField): readonly string[] | null {
  if (!('value' in field) || !('edit' in field) || field.edit?.kind !== 'list') {
    return null;
  }

  const lines = field.value.split('\n').filter((line) => line.trim() !== '');

  return lines.length > MOST_SHOWN ? lines : null;
}
