import { z } from 'zod';

// null for text that is no JSON, or holds another shape than the schema's.
export function parseJSONText<T>(text: string, schema: z.ZodType<T>): T | null {
  const parsed = z
    .string()
    .transform((json, ctx) => {
      try {
        const value: unknown = JSON.parse(json);

        return value;
      } catch {
        ctx.addIssue({ code: 'custom', message: 'the text is not JSON' });

        return z.NEVER;
      }
    })
    .pipe(schema)
    .safeParse(text);

  return parsed.success ? parsed.data : null;
}
