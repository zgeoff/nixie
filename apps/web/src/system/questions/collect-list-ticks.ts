import { isSameValue } from '../utils/is-same-value.ts';
import { pickPath } from './pick-path.ts';
import { toFieldKey } from './to-field-key.ts';
import type { QuestionField } from './types.ts';

// The items you took out of one list, by their place in it, with the list as it was then.
export interface KeptTicks {
  readonly items: readonly unknown[];
  readonly off: ReadonlySet<number>;
}

export interface ListTicks {
  readonly path: readonly (string | number)[];
  readonly lines: readonly string[];

  // what each line stands for in the action's input, or null until that is read
  readonly items: readonly unknown[] | null;
  readonly off: ReadonlySet<number>;
}

// The action's input: on its way, read, or not to be had.
export type InputRead =
  | { readonly kind: 'loading' }
  | { readonly kind: 'read'; readonly input: unknown }
  | { readonly kind: 'none' };

const NONE_OFF: ReadonlySet<number> = new Set();

// The ticks of each list, by its field's key. A list whose lines don't match the input one for one gets
// none, because a tick could stand for another item. What you took out counts until the list changes,
// also while the input can't be read, so an approval never sends it.
export function collectListTicks(
  fields: readonly QuestionField[],
  read: InputRead,
  kept: ReadonlyMap<string, KeptTicks>,
): ReadonlyMap<string, ListTicks> {
  return new Map(
    fields.flatMap((field): (readonly [string, ListTicks])[] => {
      if (!('value' in field) || !('edit' in field) || field.edit?.kind !== 'list') {
        return [];
      }

      const key = toFieldKey(field);
      const path = field.edit.path;
      const lines = field.value.split('\n');
      const earlier = kept.get(key);

      if (read.kind !== 'read') {
        const off = earlier?.off ?? NONE_OFF;

        return read.kind === 'none' && off.size === 0
          ? []
          : [[key, { path, lines, items: null, off }]];
      }

      const items = pickPath(read.input, path);

      if (!isList(items) || items.length !== lines.length) {
        return [];
      }

      const off =
        earlier !== undefined && isSameValue(earlier.items, items) ? earlier.off : NONE_OFF;

      return [[key, { path, lines, items, off }]];
    }),
  );
}

function isList(value: unknown): value is readonly unknown[] {
  return Array.isArray(value);
}
