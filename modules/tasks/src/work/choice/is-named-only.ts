import { isOneOf } from '@zgeoff/std';
import { NAMED_ONLY_OPERATIONS } from '../constants.ts';

// Whether a task gets the operation only by its own name.
export function isNamedOnly(operation: string): boolean {
  return isOneOf(operation, NAMED_ONLY_OPERATIONS);
}
