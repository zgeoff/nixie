import type { UseLimit } from '@heynixie/kernel';
import type { TaskDefinition } from '../state/stored-definition.ts';
import type { TaskParts } from '../types.ts';
import { pickAccountUses } from './pick-account-uses.ts';

// What each run and the wait of a task are held to: what whoever gave the task its tools was, and the
// task's own accounts.
export function pickHeldUses(
  parts: Pick<TaskParts, 'options'>,
  definition: Pick<TaskDefinition, 'accounts' | 'onlyUses'>,
): readonly UseLimit[] {
  const types = parts.options.accounts?.types ?? [];

  return [...definition.onlyUses, ...pickAccountUses(definition.accounts, types)];
}
