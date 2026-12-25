import { findCurrencyDigits } from './find-currency-digits.ts';

// The amount of a price as it shows on a page or in a call, such as `1,234.50`, `8,00` or `8`, as
// a plain decimal with exactly the currency's digits: `1234.50`. Null for text that is no amount of
// that currency, or has more digits after the point than the currency's smallest unit holds.
export function parseMoneyAmount(text: string, currency: string): string | null {
  const digits = findCurrencyDigits(currency);

  if (digits === null) {
    return null;
  }

  const compact = text.replaceAll(/[\s  ]/gu, '');

  if (!/^\d[\d.,]*$/u.test(compact)) {
    return null;
  }

  const split = splitDecimal(compact, digits);

  if (split === null || split.fraction.length > digits) {
    return null;
  }

  const whole = split.whole.replace(/^0+(?=\d)/u, '');

  return digits === 0 ? whole : `${whole}.${split.fraction.padEnd(digits, '0')}`;
}

interface DecimalSplit {
  readonly whole: string;
  readonly fraction: string;
}

// The last separator is the decimal point when it is the only one of its kind and does not look like
// a group of 3 digits, or when the other kind of separator comes before it
function splitDecimal(compact: string, digits: number): DecimalSplit | null {
  const lastDot = compact.lastIndexOf('.');
  const lastComma = compact.lastIndexOf(',');
  const last = Math.max(lastDot, lastComma);

  if (last === -1) {
    return { whole: compact, fraction: '' };
  }

  const separator = compact[last];
  const tail = compact.slice(last + 1);
  const head = compact.slice(0, last);
  const otherSeparator = separator === '.' ? ',' : '.';
  const hasOtherKind = head.includes(otherSeparator);
  const isRepeated = head.includes(separator ?? '.');
  const isGroup = tail.length === 3 && digits !== 3 && !hasOtherKind;

  if (isRepeated && !hasOtherKind) {
    return { whole: compact.replaceAll(/[.,]/gu, ''), fraction: '' };
  }

  if (isGroup) {
    return { whole: compact.replaceAll(/[.,]/gu, ''), fraction: '' };
  }

  if (tail === '' || !/^\d+$/u.test(tail) || /[.,]\d*[.,]/u.test(tail)) {
    return null;
  }

  return { whole: head.replaceAll(/[.,]/gu, ''), fraction: tail };
}
