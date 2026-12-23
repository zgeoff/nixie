import type { z } from 'zod';

// The value of a file of the shared folder, or null when the file was cut short or has another shape.
export function parseFile<T>(text: string, schema: z.ZodType<T>): T | null {
  let value: unknown;

  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }

  return schema.safeParse(value).data ?? null;
}
