import { z } from 'zod';

const ACTIONS = z.array(z.string());

// What a task was given, as its row keeps it. null is all that a task may hold.
export function parseActions(column: string | null): readonly string[] | null {
  return column === null ? null : ACTIONS.parse(JSON.parse(column));
}
