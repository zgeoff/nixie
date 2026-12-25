import { z } from 'zod';

const listened = z.object({ callID: z.string() });

// The call whose sound calls.listen let through.
export function parseListened(value: unknown): z.infer<typeof listened> {
  return listened.parse(value);
}
