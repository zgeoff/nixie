import { z } from 'zod';

const originsSchema = z.array(z.string());

// The origins of an entry row, which the row holds as JSON text
export function parseOrigins(text: string): readonly string[] {
  return originsSchema.parse(JSON.parse(text));
}
