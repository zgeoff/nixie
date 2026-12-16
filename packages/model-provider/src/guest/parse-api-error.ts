import { isRecord } from '@zgeoff/std';
import type { APIError } from '../types.ts';

// Reads the error out of an error response's body. A body in no known shape has no code.
export function parseAPIError(status: number, text: string): APIError {
  const body = parseJSON(text);
  const fields = isRecord(body) ? body['error'] : undefined;

  if (!isRecord(fields)) {
    return { status, code: null, message: text };
  }

  const code = pickText(fields['code']) ?? pickText(fields['type']);

  return { status, code, message: pickText(fields['message']) ?? '' };
}

function parseJSON(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function pickText(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}
