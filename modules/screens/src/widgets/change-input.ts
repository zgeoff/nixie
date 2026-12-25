import { field } from '@heynixie/kernel';
import { z } from 'zod';
import { widgetManifest } from './constants.ts';

const path = z.string().min(1).max(230);

const mediaType = z
  .string()
  .max(100)
  .regex(/^[a-z0-9][a-z0-9.+-]*\/[a-z0-9][a-z0-9.+-]*$/iu)
  .describe(
    "Such as text/css. Left out, a text gets the type of its path's ending, or else text/plain, and a file keeps its own.",
  )
  .optional();

// Copies in what the file holds, or a text.
export const putInput = z.strictObject({
  path: path.describe('Where it goes in the widget, such as index.html or art/tide.svg.'),
  text: z.string().describe('The whole text of the file.').optional(),
  fileID: field.file().describe('A file that you can open, in place of text.').optional(),
  mediaType,
});

const replaceInput = z.strictObject({
  path,
  find: z.string().min(1).describe('Text that is in the file exactly once.'),
  replace: z.string().describe('What takes its place. Leave it empty to delete it.'),
});

const moveInput = z.strictObject({ path, to: path });

export const nameInput = z
  .string()
  .trim()
  .min(1)
  .max(128)
  .describe('A name that no other has, such as Tide board.');

// One change to a widget, with exactly one of its parts.
export const changeInput = z.union([
  z.strictObject({ put: putInput.describe('Adds a file, or replaces the one there.') }),
  z.strictObject({ replace: replaceInput.describe('Replaces one passage of a file.') }),
  z.strictObject({ move: moveInput }),
  z.strictObject({ remove: z.strictObject({ path }) }),
  z.strictObject({
    manifest: widgetManifest.partial().describe('The new fields. The others stay.'),
  }),
  z.strictObject({ name: nameInput }),
]);
