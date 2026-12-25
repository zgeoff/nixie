import { toFieldKey } from './to-field-key.ts';
import type { QuestionField } from './types.ts';

// The words a line shows in its form, or null when the line shows no form. A line of words shows
// one only while the user edits the card, and a field that has only a form always shows its own. The
// drafts are by each field's key.
export function pickFieldDraft(
  field: QuestionField,
  drafts: ReadonlyMap<string, string>,
  isEditing: boolean,
): string | null {
  if (!('edit' in field) || field.edit === undefined) {
    return null;
  }

  const draft = drafts.get(toFieldKey(field));

  if (!('value' in field)) {
    return draft ?? '';
  }

  return isEditing && field.edit.kind === 'text' ? (draft ?? field.value) : null;
}
