import { z } from 'zod';

const windowSchema = z.object({
  account: z.string(),
  origin: z.string(),
  entryVersion: z.number(),
  group: z.string().optional(),
});

export type ExpectedWindow = z.infer<typeof windowSchema>;

// The window an account call's action hash covers, or null for a call that holds none
export function readExpectedWindow(value: unknown): ExpectedWindow | null {
  const parsed = windowSchema.safeParse(value);

  return parsed.success ? parsed.data : null;
}
