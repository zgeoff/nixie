import type { SubjectRef } from '@heynixie/kernel';
import { z } from 'zod';

const COPIES = z.array(z.object({ type: z.string(), id: z.string() }));

// The subjects a table keeps for a timer or a repeat.
export function parseCopies(column: string): readonly SubjectRef[] {
  return COPIES.parse(JSON.parse(column));
}
