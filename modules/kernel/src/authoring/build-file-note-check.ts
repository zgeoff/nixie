import { z } from 'zod';
import { FILE_NOTE_CHECK } from '../constants.ts';
import { fileNotes } from './file-notes.ts';
import type { ParsedFile } from './file-notes.ts';

// A check that notes each value that reaches it. It refuses one only when a caller asks for that.
export function buildFileNoteCheck(rule: Omit<ParsedFile, 'value'>): z.core.$ZodCheck<string> {
  const check = new z.core.$ZodCheck({ check: FILE_NOTE_CHECK });

  // oxlint-disable-next-line no-underscore-dangle -- zod takes a check's function under this name
  check._zod.check = (payload: z.core.ParsePayload<string>) => {
    const file = { value: payload.value, ...rule };
    const notes = fileNotes.current;

    notes?.found.push(file);

    if (notes?.isRefused(file) === true) {
      payload.issues.push({ code: 'custom', input: payload.value, inst: check });
    }
  };

  return check;
}
