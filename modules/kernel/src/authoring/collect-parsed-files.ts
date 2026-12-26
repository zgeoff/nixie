import type { z } from 'zod';
import type { ParsedFile } from './file-notes.ts';
import { parseWithNotes } from './parse-with-notes.ts';

// Every value that a field.file() of the type takes while the type parses the input, also in a
// branch that then fails, before a transform changes it, or in a set. No JSON Schema shows these.
export function collectParsedFiles(type: z.ZodType, sent: unknown): readonly ParsedFile[] {
  return parseWithNotes(type, sent, () => false).found;
}
