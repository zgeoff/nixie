import type { TaskDefinition } from '../state/stored-definition.ts';

// The names of what a task was given. null is all that a task may hold.
export function pickActionNames(
  definition: Pick<TaskDefinition, 'actions'>,
): readonly string[] | null {
  return definition.actions?.map((action) => action.name) ?? null;
}
