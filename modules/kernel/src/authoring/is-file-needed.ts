import type { z } from 'zod';
import type { ParsedFile } from './file-notes.ts';
import { parseWithNotes } from './parse-with-notes.ts';

// Whether the type takes an input that it accepts only because its file fields take these values. A
// value that another branch takes as text, or that a branch which failed took, isn't needed.
export function isFileNeeded(
  type: z.ZodType,
  sent: unknown,
  isAsked: (file: ParsedFile) => boolean,
): boolean {
  return !parseWithNotes(type, sent, isAsked).isAccepted;
}
