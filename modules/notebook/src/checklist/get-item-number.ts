import { P, match } from 'ts-pattern';
import type { ChecklistChange } from '../inputs/checklist-change.ts';

export type ItemChange = Exclude<ChecklistChange, { add: string }>;

export function getItemNumber(change: ItemChange): number {
  return match(change)
    .with({ check: P.number }, (check) => check.check)
    .with({ uncheck: P.number }, (uncheck) => uncheck.uncheck)
    .with({ edit: P.number }, (edit) => edit.edit)
    .with({ move: P.number }, (move) => move.move)
    .with({ remove: P.number }, (remove) => remove.remove)
    .exhaustive();
}
