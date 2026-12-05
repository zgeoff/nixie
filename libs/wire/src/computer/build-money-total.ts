import { parseMoneyAmount } from './parse-money-amount';

// The total of a page as the guest reports it and the approval binds it: the amount with its
// currency's digits, a space and the ISO code, such as `8.00 EUR`. Null for an amount that is none.
export function buildMoneyTotal(amountText: string, currency: string): string | null {
  const amount = parseMoneyAmount(amountText, currency);

  return amount === null ? null : `${amount} ${currency}`;
}

export interface MoneyTotal {
  readonly amount: string;
  readonly currency: string;
}

// Takes a total such as `8.00 EUR` apart, or returns null for text that is not one
export function parseMoneyTotal(total: string): MoneyTotal | null {
  const match = /^(?<amount>\d+(?:\.\d+)?) (?<currency>[A-Z]{3})$/u.exec(total);
  const amount = match?.groups?.['amount'];
  const currency = match?.groups?.['currency'];

  return amount === undefined || currency === undefined ? null : { amount, currency };
}

export interface DeclaredMoney {
  readonly value: string;
  readonly currency: string;
}

// Whether a total and a declared amount are the same sum to the currency's smallest unit
export function isSameMoney(total: string, declared: DeclaredMoney): boolean {
  const parsed = parseMoneyTotal(total);

  if (parsed === null || parsed.currency !== declared.currency) {
    return false;
  }

  return parsed.amount === parseMoneyAmount(declared.value, declared.currency);
}
