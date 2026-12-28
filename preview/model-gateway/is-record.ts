import type { Fields } from './types.ts';

// The standalone image builds from this folder alone, so it cannot import workspace helpers.
export function isRecord(value: unknown): value is Fields {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
