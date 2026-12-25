import type { WholeDefinition } from '../state/stored-definition.ts';
import { buildMockDefinition } from './build-mock-definition.ts';

// What a task that was given one tool, two dollars and no place has.
export function buildMockWholeDefinition(
  overrides: Partial<WholeDefinition> = {},
): WholeDefinition {
  return { ...buildMockDefinition(), places: [], ...overrides };
}
