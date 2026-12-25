import { isRecord } from '@zgeoff/std';

// Whether a part of v1's config sets anything, since an empty map sets nothing at any depth.
export function hasSetValue(value: unknown): boolean {
  return isRecord(value)
    ? Object.values(value).some((held) => hasSetValue(held))
    : value !== undefined && value !== null;
}
