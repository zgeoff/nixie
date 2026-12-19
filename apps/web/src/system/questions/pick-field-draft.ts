import type { QuestionField } from './types.ts';

// The words a line shows in its form, or null when the line shows no form. A line of words shows
// one only while the user edits the card, and a field that has only a form always shows its own.
export function pickFieldDraft(
  field: QuestionField,
  drafts: ReadonlyMap<string, string>,
  isEditing: boolean,
): string | null {
  if (!('edit' in field) || field.edit === undefined) {
    return null;
  }

  if (!('value' in field)) {
    return drafts.get(field.label) ?? '';
  }

  return isEditing && field.edit.kind === 'text' ? (drafts.get(field.label) ?? field.value) : null;
}
