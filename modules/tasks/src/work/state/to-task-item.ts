import type { TaskItemRow } from '../../types.ts';
import type { TaskItem } from '../types.ts';
import { parseDefinition } from './parse-definition.ts';

export function toTaskItem(row: TaskItemRow): TaskItem {
  return {
    ...row,
    definition: parseDefinition(row.definition),
    covered: row.covered === null ? null : parseDefinition(row.covered),
  };
}
