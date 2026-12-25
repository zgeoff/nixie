import { match } from 'ts-pattern';
import type { QuestionField } from './types.ts';

// Whether the card has a form for the line.
export function isEditableField(field: QuestionField): boolean {
  if (!('edit' in field) || field.edit === undefined) {
    return false;
  }

  return match(field.edit.kind)
    .with('text', 'schema', 'time', () => true)
    .with('list', () => false)
    .exhaustive();
}
