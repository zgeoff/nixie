import type { QuestionField } from './types.ts';

// What the card keeps a field's draft under. A field that takes an edit goes by the place it edits,
// because two fields of one card can share a label.
export function toFieldKey(field: QuestionField): string {
  return 'edit' in field && field.edit !== undefined
    ? JSON.stringify(field.edit.path)
    : field.label;
}
