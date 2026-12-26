import { MICROS } from '../constants.ts';
import { findCurrencyDigits } from './find-currency-digits.ts';

// Millionths of a currency at the decimals that it has, such as 8.00 EUR, 1.234 KWD and 800 JPY. A
// code that no currency has takes 2, as most do.
export function formatAmount(micros: number, currency: string): string {
  const digits = findCurrencyDigits(currency) ?? 2;
  const scale = 10 ** digits;

  return `${(Math.round((micros * scale) / MICROS) / scale).toFixed(digits)} ${currency}`;
}
