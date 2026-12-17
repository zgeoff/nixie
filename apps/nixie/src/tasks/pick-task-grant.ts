import { nixieGrants } from '../build-nixie-features.ts';
import type { NixieGrant } from '../build-nixie-features.ts';

// The part of the assistant's grant a task's dispatch holds: only the operations of the task's own
// tools, so core refuses any other call from the task as out of scope.
export function pickTaskGrant(operations: readonly string[]): readonly NixieGrant[] {
  return nixieGrants.assistant.filter((granted) => operations.includes(granted));
}
