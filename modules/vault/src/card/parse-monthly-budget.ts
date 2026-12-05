import { toMicros } from '@heynixie/policy/budget';

// The monthly limit of a card, from a decimal string in dollars, as whole micros. Null for text
// that is no amount above 0.
export function parseMonthlyBudget(text: string): number | null {
  if (!/^\d{1,9}(?:\.\d{1,2})?$/u.test(text)) {
    return null;
  }

  const dollars = Number(text);

  return dollars > 0 ? toMicros(dollars) : null;
}
