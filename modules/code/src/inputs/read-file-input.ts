import { z } from 'zod';
import { buildFileIDField } from './build-file-id-field.ts';

export const readFileInput = z.strictObject(
  { file: buildFileIDField("The file's ID from a code_run result.") },
  { error: "send { file } with a file's ID" },
);
