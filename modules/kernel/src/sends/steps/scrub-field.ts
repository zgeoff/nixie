import { P, match } from 'ts-pattern';
import { scrubStrings } from '../../act/scrub-strings.ts';
import type { DescriptionField } from '../../types.ts';

type ScrubText = (text: string) => string;

// Cuts known secrets from every word a card line shows. The path of an edit and the ID of a file
// name what the kernel looks up, so they stay.
export function scrubField(field: DescriptionField, scrubText: ScrubText): DescriptionField {
  const label = scrubText(field.label);

  return match(field)
    .returnType<DescriptionField>()
    .with({ file: P.nonNullable }, (shown) => ({ ...shown, label }))
    .with({ html: P.string }, (shown) => ({ ...shown, label, html: scrubText(shown.html) }))
    .with({ value: P.string }, (shown) => ({
      ...shown,
      label,
      value: scrubText(shown.value),
      ...(shown.edit === undefined ? {} : { edit: scrubEdit(shown.edit, scrubText) }),
    }))
    .otherwise((form) => ({ label, edit: scrubEdit(form.edit, scrubText) }));
}

type FieldEdit = NonNullable<Extract<DescriptionField, { value: string }>['edit']>;

function scrubEdit(edit: FieldEdit, scrubText: ScrubText): FieldEdit {
  if (edit.kind !== 'schema') {
    return edit;
  }

  const schema = Object.fromEntries(
    Object.entries(edit.schema).map(([key, part]) => [key, scrubStrings(part, scrubText)]),
  );

  return { ...edit, schema };
}
