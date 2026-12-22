import { z } from 'zod';
import type { TaskAction } from '../types.ts';

const source = z.enum(['nixie', 'server', 'trigger']);
const CHOICE = z.array(z.object({ name: z.string(), source }));

// What a task was given, as its row keeps it. null is all that a task may hold.
export function parseChoice(column: string | null): readonly TaskAction[] | null {
  return column === null ? null : CHOICE.parse(JSON.parse(column));
}
