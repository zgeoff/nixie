import { z } from 'zod';

const pastedSpan = z.object({
  start: z.int().nonnegative(),
  end: z.int().nonnegative(),
  source: z.enum(['pasted', 'dropped']),
});

// The parts of a message that the user pasted or dropped, in UTF-16 code units of its text.
export const pastedSpansSchema = z.array(pastedSpan);

export type PastedSpans = z.infer<typeof pastedSpansSchema>;
