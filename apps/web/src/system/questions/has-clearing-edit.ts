import type { FieldChange } from './collect-edits.ts';
import type { QuestionField } from './types.ts';

// Whether an edit takes another part of the action out with it, such as the HTML of a mail whose text
// changes.
export function hasClearingEdit(
  fields: readonly QuestionField[],
  edits: readonly FieldChange[],
): boolean {
  const edited = new Set(edits.map((edit) => JSON.stringify(edit.path)));

  return fields.some(
    (field) =>
      'edit' in field &&
      field.edit !== undefined &&
      (field.edit.clears ?? []).length > 0 &&
      edited.has(JSON.stringify(field.edit.path)),
  );
}
