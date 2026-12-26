import { z } from 'zod';

// Why an operation could not use the file it names.
export const fileRefusal = z.object({ kind: z.enum(['no-file', 'damaged']) });

export function describeFileRefusal(refusal: z.infer<typeof fileRefusal>): string {
  return refusal.kind === 'no-file'
    ? 'The file is gone.'
    : "The file's record is damaged, so nixie can't open it.";
}
