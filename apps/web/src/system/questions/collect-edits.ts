import type { QuestionField } from './types.ts';

interface FieldChange {
  readonly path: (string | number)[];
  readonly value: string;
}

// The fields whose words the user changed, by the path each edit names. A draft equal to the card is
// no edit.
export function collectEdits(
  fields: readonly QuestionField[],
  drafts: ReadonlyMap<string, string>,
): FieldChange[] {
  return fields.flatMap((field) => {
    if (!('value' in field) || field.edit === undefined) {
      return [];
    }

    const draft = drafts.get(field.label);

    return draft === undefined || draft === field.value
      ? []
      : [{ path: [...field.edit.path], value: draft }];
  });
}
