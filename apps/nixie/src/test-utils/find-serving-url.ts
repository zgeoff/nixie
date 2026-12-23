import { z } from 'zod';

const servingLine = z.object({ event: z.literal('nixie.serving'), url: z.string() });

// The address in the line that nixie start prints once it serves, or null when no line holds one.
export function findServingURL(lines: readonly string[]): string | null {
  for (const line of lines) {
    const event: unknown = line.startsWith('{') ? JSON.parse(line) : null;
    const parsed = servingLine.safeParse(event);

    if (parsed.success) {
      return parsed.data.url;
    }
  }

  return null;
}
