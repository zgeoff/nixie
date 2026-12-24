import type { QuestionField } from './types.ts';

const MOST_SHOWN = 5;

// The items of a line that lists more than a card should show at once, or null for any other line.
export function pickListItems(field: QuestionField): readonly string[] | null {
  if (!('value' in field)) {
    return null;
  }

  const lines = field.value.split('\n').filter((line) => line.trim() !== '');

  const isList =
    ('edit' in field && field.edit?.kind === 'list') ||
    lines.every((line) => /^[-*•] /u.test(line));

  return isList && lines.length > MOST_SHOWN ? lines : null;
}
