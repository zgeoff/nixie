import { match } from 'ts-pattern';
import { toFieldKey } from './to-field-key.ts';
import type { QuestionField } from './types.ts';

export interface FieldChange {
  readonly path: (string | number)[];
  readonly value: unknown;
}

// What the form of a line that isn't plain words says now, such as a rule's or a time's.
export type SchemaDraft =
  | {
      readonly kind: 'built';
      readonly value: unknown;

      // the value as the card says it once you approve, when the form can say it in a few words
      readonly words?: string;
    }
  | {
      readonly kind: 'invalid';
      readonly message: string;

      // what the form holds, which no value can say, so it opens again as you left it
      readonly form?: unknown;
    };

// The fields the user wrote in, by the path each edit names. A draft equal to the card's own words is
// no edit, and a form with no words of its own counts once the user writes something in it. The drafts
// are by each field's key.
export function collectEdits(
  fields: readonly QuestionField[],
  drafts: ReadonlyMap<string, string>,
  schemaDrafts: ReadonlyMap<string, SchemaDraft> = new Map(),
): FieldChange[] {
  return fields.flatMap((field) => {
    if (!('edit' in field) || field.edit === undefined) {
      return [];
    }

    const path = [...field.edit.path];

    return match(field.edit.kind)
      .with('schema', 'time', () => {
        const built = schemaDrafts.get(toFieldKey(field));

        return built?.kind === 'built' ? [{ path, value: built.value }] : [];
      })
      .with('text', 'list', () => {
        const draft = drafts.get(toFieldKey(field));
        const shown = 'value' in field ? field.value : '';

        return draft === undefined || draft === shown ? [] : [{ path, value: draft }];
      })
      .exhaustive();
  });
}
