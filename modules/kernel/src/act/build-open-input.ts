import { isRecord } from '@zgeoff/std';
import type { JsonValue } from '../core-tier/types.ts';

// The input without the fields that the operation marks as secret.
export function buildOpenInput(input: JsonValue, secretFields: readonly string[]): JsonValue {
  if (secretFields.length === 0 || !isRecord(input)) {
    return input;
  }

  return Object.fromEntries(
    Object.entries(input).filter(([field]) => !secretFields.includes(field)),
  );
}
