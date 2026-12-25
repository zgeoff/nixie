import { storedDefinition } from './stored-definition.ts';
import type { TaskDefinition } from './stored-definition.ts';

// All that a task was given and told beside its words, as its row keeps it.
export function parseDefinition(column: string): TaskDefinition {
  return storedDefinition.parse(JSON.parse(column));
}
