import { z } from 'zod';
import { FILE_NOTE_CHECK } from '../constants.ts';
import { fileNotes } from './file-notes.ts';
import type { ParsedFile } from './file-notes.ts';

// A check that notes each value that reaches it. It refuses one only when a caller asks for that.
export function buildFileNoteCheck(rule: Omit<ParsedFile, 'value'>): z.core.$ZodCheck<string> {
  const check: z.core.$ZodCheck<string> = z.check<string>((payload) => {
    const file = { value: payload.value, ...rule };
    const notes = fileNotes.current;

    notes?.found.push(file);

    if (notes?.isRefused(file) === true) {
      payload.issues.push({ code: 'custom', input: payload.value, inst: check });
    }
  });

  // oxlint-disable-next-line no-underscore-dangle -- zod keeps a check's name under this name
  check._zod.def.check = FILE_NOTE_CHECK;

  return check;
}
