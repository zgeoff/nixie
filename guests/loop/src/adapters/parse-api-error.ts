import { z } from 'zod';
import type { APIError } from './types';

const errorBodySchema = z.object({
  error: z.object({
    code: z.string().nullish(),
    type: z.string().nullish(),
    message: z.string().nullish(),
  }),
});

// Reads the error out of an error response's body. A body in no known shape has no code.
export function parseAPIError(status: number, text: string): APIError {
  const parsed = errorBodySchema.safeParse(parseJSON(text));

  if (!parsed.success) {
    return { status, code: null, message: text };
  }

  const fields = parsed.data.error;

  return { status, code: fields.code ?? fields.type ?? null, message: fields.message ?? '' };
}

function parseJSON(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
