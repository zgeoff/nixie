import { z } from 'zod';
import { FILE_NOTE_CHECK } from '../constants.ts';

export interface ParsedFile {
  readonly value: string;

  // The rule of the field that took the value.
  readonly mediaTypes: readonly string[] | null;
  readonly maxBytes: number | null;
}

const parsing: { found: ParsedFile[] | null } = { found: null };

// Every value that a field.file() of the type takes while the type parses the input, also in a
// branch that then fails, before a transform changes it, or in a set. No JSON Schema shows these.
export function collectParsedFiles(type: z.ZodType, sent: unknown): readonly ParsedFile[] {
  const outer = parsing.found;
  const found: ParsedFile[] = [];

  parsing.found = found;

  try {
    type.safeParse(sent);
  } finally {
    parsing.found = outer;
  }

  return found;
}

// A check that refuses nothing, and notes each value that reaches it while a caller collects them.
export function buildFileNoteCheck(rule: Omit<ParsedFile, 'value'>): z.core.$ZodCheck<string> {
  const check = new z.core.$ZodCheck({ check: FILE_NOTE_CHECK });

  // oxlint-disable-next-line no-underscore-dangle -- zod takes a check's function under this name
  check._zod.check = (payload: z.core.ParsePayload<string>) => {
    parsing.found?.push({ value: payload.value, ...rule });
  };

  return check;
}
