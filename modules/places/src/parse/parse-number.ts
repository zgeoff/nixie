import type { PhoneNumber } from '../types.ts';

const LEAST_DIGITS = 6;
const MOST_DIGITS = 15;

// A phone number with its country, as + and its digits, or null for text that is none.
export function parseNumber(text: string): PhoneNumber | null {
  const trimmed = text.trim();
  const digits = /^\+[\d\s-]+$/u.test(trimmed) ? trimmed.replaceAll(/[+\s-]/gu, '') : '';

  return digits.length >= LEAST_DIGITS && digits.length <= MOST_DIGITS
    ? { kind: 'number', digits }
    : null;
}
