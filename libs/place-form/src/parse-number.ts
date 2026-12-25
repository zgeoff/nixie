const WRITTEN_NUMBER = /^\+[\d\s-]+$/u;
const KEPT_NUMBER = /^\+\d{6,15}$/u;

// A phone number with its country, as a plus and its digits alone, such as +447700900123. The text may
// hold spaces and dashes after the plus. Null for text that is no such number.
export function parseNumber(text: string): string | null {
  const trimmed = text.trim();
  const number = trimmed.replaceAll(/[\s-]/gu, '');

  return WRITTEN_NUMBER.test(trimmed) && KEPT_NUMBER.test(number) ? number : null;
}
