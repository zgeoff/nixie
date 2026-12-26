import { isCovered } from './is-covered.ts';
import { isNamedOnly } from './is-named-only.ts';
import type { GivenChoice } from './pick-given-choice.ts';

// Whether a task gets the operation. One with no list gets all but those that a list has to name.
export function isGiven(choice: GivenChoice, operation: string): boolean {
  if (choice.without.includes(operation)) {
    return false;
  }

  return choice.names === null ? !isNamedOnly(operation) : isCovered(choice.names, operation);
}
