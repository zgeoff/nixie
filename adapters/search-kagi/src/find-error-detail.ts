import { z } from 'zod';

const detail = z.object({ code: z.string(), message: z.string().nullish() });
const errorSchema = z.object({ error: z.array(detail).min(1) });

// What Kagi says went wrong, or null when its answer doesn't say.
export function findErrorDetail(body: unknown): string | null {
  const error = errorSchema.safeParse(body);

  return error.success
    ? error.data.error.map((entry) => entry.message ?? entry.code).join('; ')
    : null;
}
