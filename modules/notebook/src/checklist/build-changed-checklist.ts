import { P, match } from 'ts-pattern';
import type { ChecklistChange } from '../inputs/checklist-change.ts';
import type { ChecklistItem } from '../types.ts';
import { buildItem } from './build-item.ts';
import { getItemNumber } from './get-item-number.ts';
import type { ItemChange } from './get-item-number.ts';

export type ChangedChecklist =
  | {
      readonly kind: 'changed';
      readonly items: readonly ChecklistItem[];

      // the numbers of the new items
      readonly added: readonly number[];
    }
  | { readonly kind: 'no-item'; readonly item: number };

// Applies every change in order, or none of them when one names an item that isn't there.
export function buildChangedChecklist(
  current: readonly ChecklistItem[],
  changes: readonly ChecklistChange[],
): ChangedChecklist {
  const items = [...current];
  const added: number[] = [];

  for (const change of changes) {
    const missing = match(change)
      .returnType<number | null>()
      .with({ add: P.string }, (add) => {
        items.push(buildItem({ text: add.add, detail: add.detail, section: add.section }));
        added.push(items.length);

        return null;
      })
      .with(
        { check: P.number },
        { uncheck: P.number },
        { edit: P.number },
        { move: P.number },
        { remove: P.number },
        (itemChange) => {
          const number = getItemNumber(itemChange);
          const item = items[number - 1];

          if (item === undefined || item.isRemoved === true) {
            return number;
          }

          items[number - 1] = buildChangedItem(item, itemChange);

          return null;
        },
      )
      .exhaustive();

    if (missing !== null) {
      return { kind: 'no-item', item: missing };
    }
  }

  return { kind: 'changed', items, added };
}

function buildChangedItem(item: ChecklistItem, change: ItemChange): ChecklistItem {
  return match(change)
    .returnType<ChecklistItem>()
    .with({ check: P.number }, () => ({ ...item, isChecked: true }))
    .with({ uncheck: P.number }, () => ({ ...item, isChecked: false }))
    .with({ move: P.number }, (move) => ({ ...item, section: move.section }))
    .with({ remove: P.number }, () => ({
      text: '',
      detail: null,
      section: null,
      isChecked: false,
      isRemoved: true,
    }))
    .with({ edit: P.number }, (edit) => ({
      ...item,
      text: edit.text ?? item.text,
      detail: edit.detail === undefined ? item.detail : edit.detail,
    }))
    .exhaustive();
}
