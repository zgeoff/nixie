import { P, match } from 'ts-pattern';
import { z } from 'zod';
import { scrubJSON } from '../../act/scrub-json.ts';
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
    .with({ edit: P.nonNullable }, (form) => ({
      ...form,
      label,
      edit: scrubEdit(form.edit, scrubText),
    }))
    .otherwise(() => ({ label, isPrivate: true }));
}

type FieldEdit = NonNullable<Extract<DescriptionField, { value: string }>['edit']>;

const schemaText = z.string().transform((text): unknown => JSON.parse(text));
const jsonSchema = z.record(z.string(), z.json());

// The names of a schema's properties show on the card too. The log keeps the schema as JSON, so it
// is read as JSON here.
function scrubEdit(edit: FieldEdit, scrubText: ScrubText): FieldEdit {
  if (edit.kind !== 'schema') {
    return edit;
  }

  const schema = schemaText.pipe(jsonSchema).parse(JSON.stringify(edit.schema));

  return { ...edit, schema: jsonSchema.parse(scrubJSON(schema, scrubText)) };
}
