import type { TaskParts } from '../types.ts';

// The triggers that a task may wait for now, by name.
export function readTriggerNames(parts: Pick<TaskParts, 'options'>): readonly string[] {
  return parts.options.listTriggers().map((trigger) => trigger.name);
}
