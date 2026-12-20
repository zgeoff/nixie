import type { QuestionField } from './types.ts';

export interface FieldChange {
  readonly path: (string | number)[];
  readonly value: string;
}

// The fields the user wrote in, by the path each edit names. A draft equal to the card's own words is
// no edit, and a form with no words of its own counts once the user writes something in it.
export function collectEdits(
  fields: readonly QuestionField[],
  drafts: ReadonlyMap<string, string>,
): FieldChange[] {
  return fields.flatMap((field) => {
    if (!('edit' in field) || field.edit === undefined) {
      return [];
    }

    const draft = drafts.get(field.label);
    const shown = 'value' in field ? field.value : '';

    return draft === undefined || draft === shown
      ? []
      : [{ path: [...field.edit.path], value: draft }];
  });
}
