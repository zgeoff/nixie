import type { NoteRefusal } from '../note/note-refusal';
import { buildRefusal } from '../note/note-refusal';
import type { ChecklistChange, ChecklistItem } from './types';

type Outcome =
  | { readonly kind: 'refused'; readonly refusal: NoteRefusal }
  | { readonly kind: 'changed'; readonly items: ChecklistItem[]; readonly added: number[] };

export function applyChecklistChanges(
  current: readonly ChecklistItem[],
  changes: readonly ChecklistChange[],
): Outcome {
  const items = current.map((item) => ({ ...item }));
  const added: number[] = [];

  for (const change of changes) {
    if ('add' in change) {
      const { add, ...fields } = change;

      added.push(items.push({ ...fields, text: add, checked: false }));
      continue;
    }

    const number = pickItemNumber(change);
    const item = items[number - 1];

    if (item === undefined) {
      return {
        kind: 'refused',
        refusal: buildRefusal(
          'UNKNOWN_ITEM',
          `there is no item ${String(number)} on this checklist`,
        ),
      };
    }

    if ('check' in change || 'uncheck' in change) {
      item.checked = 'check' in change;
    } else if ('move' in change) {
      if (change.section === null) {
        delete item.section;
      } else {
        item.section = change.section;
      }
    } else {
      if (change.text === undefined && change.note === undefined) {
        return {
          kind: 'refused',
          refusal: buildRefusal('NOTHING_TO_CHANGE', `set text or note for item ${String(number)}`),
        };
      }

      item.text = change.text ?? item.text;

      if (change.note === null) {
        delete item.note;
      } else if (change.note !== undefined) {
        item.note = change.note;
      }
    }
  }

  return { kind: 'changed', items, added };
}

function pickItemNumber(change: Exclude<ChecklistChange, { add: string }>): number {
  if ('check' in change) {
    return change.check;
  }

  if ('uncheck' in change) {
    return change.uncheck;
  }

  return 'move' in change ? change.move : change.edit;
}
