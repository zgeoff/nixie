import { parseMoneyAmount } from './parse-money-amount.ts';

// The mark a total takes when the page shows a bare `$`, which many currencies share. Each of them
// has 2 digits on a price page, so the amount reads as dollars and cents.
export const DOLLAR_MARK = '$';

// The total of a page: the amount with its currency's digits, a space and the ISO code, such as
// `8.00 EUR`, or the dollar mark, such as `8.00 $`. Null for an amount that is none.
export function buildMoneyTotal(amountText: string, currency: string): string | null {
  const digitsOf = currency === DOLLAR_MARK ? 'USD' : currency;
  const amount = parseMoneyAmount(amountText, digitsOf);

  return amount === null ? null : `${amount} ${currency}`;
}

export interface MoneyTotal {
  readonly amount: string;

  // an ISO code, or the dollar mark
  readonly currency: string;
}

// Takes a total such as `8.00 EUR` or `8.00 $` apart, or returns null for text that is not one
export function parseMoneyTotal(total: string): MoneyTotal | null {
  const match = /^(?<amount>\d+(?:\.\d+)?) (?<currency>[A-Z]{3}|\$)$/u.exec(total);
  const amount = match?.groups?.['amount'];
  const currency = match?.groups?.['currency'];

  return amount === undefined || currency === undefined ? null : { amount, currency };
}
