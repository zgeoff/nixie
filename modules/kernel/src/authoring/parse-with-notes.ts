import type { z } from 'zod';
import { fileNotes } from './file-notes.ts';
import type { FileNotes, ParsedFile } from './file-notes.ts';

export interface NotedParse {
  readonly found: readonly ParsedFile[];
  readonly isAccepted: boolean;
}

// Parses the input with the files that its fields take noted, and those the caller names refused.
export function parseWithNotes(
  type: z.ZodType,
  sent: unknown,
  isRefused: FileNotes['isRefused'],
): NotedParse {
  const outer = fileNotes.current;
  const found: ParsedFile[] = [];

  fileNotes.current = { found, isRefused };

  try {
    return { found, isAccepted: type.safeParse(sent).success };
  } finally {
    fileNotes.current = outer;
  }
}
