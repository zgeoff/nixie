import { z } from 'zod';

// A column whose text is JSON of the given shape. Text that isn't JSON fails as any other bad value.
export function buildJSONColumn<T>(schema: z.ZodType<T>) {
  return z
    .string()
    .transform((text, ctx) => {
      try {
        const parsed: unknown = JSON.parse(text);

        return parsed;
      } catch {
        ctx.addIssue({ code: 'custom', message: 'not JSON' });

        return z.NEVER;
      }
    })
    .pipe(schema);
}
