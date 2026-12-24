import type { ChecklistChange } from '../inputs/checklist-change.ts';

export type ItemChange = Exclude<ChecklistChange, { add: string }>;

export function getItemNumber(change: ItemChange): number {
  if ('check' in change) {
    return change.check;
  }

  if ('uncheck' in change) {
    return change.uncheck;
  }

  return 'move' in change ? change.move : change.edit;
}
