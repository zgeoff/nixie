import { NAMED_ONLY_OPERATIONS } from '../constants.ts';

const NAMED_ONLY: ReadonlySet<string> = new Set(NAMED_ONLY_OPERATIONS);

// Whether a task gets the operation only by its own name.
export function isNamedOnly(operation: string): boolean {
  return NAMED_ONLY.has(operation);
}
