import { isRecord } from '@zgeoff/std';

// Whether one of the strings in a request holds the text as it stands, which its JSON would show
// with escapes.
export function hasText(value: unknown, text: string): boolean {
  if (typeof value === 'string') {
    return value.includes(text);
  }

  if (Array.isArray(value)) {
    return value.some((entry) => hasText(entry, text));
  }

  return isRecord(value) && Object.values(value).some((entry) => hasText(entry, text));
}
