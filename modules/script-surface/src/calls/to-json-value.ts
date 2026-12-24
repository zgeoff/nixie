import type { JsonValue } from '@heynixie/script-replay';
import { z } from 'zod';

// A value as JSON holds it, with null for nothing.
export function toJSONValue(value: unknown): JsonValue {
  const text: string | undefined = JSON.stringify(value);

  return text === undefined ? null : z.json().parse(JSON.parse(text));
}
