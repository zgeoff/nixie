import { parseChoice } from './parse-choice.ts';

// The names of what a task was given. null is all that a task may hold.
export function parseActions(column: string | null): readonly string[] | null {
  return parseChoice(column)?.map((action) => action.name) ?? null;
}
