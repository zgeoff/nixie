import { toFieldKey } from './to-field-key.ts';
import type { QuestionField } from './types.ts';

// A line of a card once its question is answered, with no form. It shows the words the user approved,
// or the field's own when the answer approved nothing. The drafts are by each field's key.
export function pickAnsweredField(
  field: QuestionField,
  drafts: ReadonlyMap<string, string>,
  isApproved: boolean,
): QuestionField {
  if (!('edit' in field) || field.edit === undefined) {
    return field;
  }

  const own = 'value' in field ? field.value : '';

  return { label: field.label, value: isApproved ? (drafts.get(toFieldKey(field)) ?? own) : own };
}
