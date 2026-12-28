import type { SubjectRef } from '@heynixie/kernel';
import { z } from 'zod';

const SUBJECTS = z.array(z.object({ type: z.string(), id: z.string() }));

// The subjects a table keeps for a timer or a repeat.
export function parseSubjects(column: string): readonly SubjectRef[] {
  return SUBJECTS.parse(JSON.parse(column));
}
