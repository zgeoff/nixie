import { parseMoneyAmount } from './parse-money-amount';

// The mark a total takes when the page shows a bare `$`, which many currencies share. Each of them
// has 2 digits on a price page, so the amount reads as dollars and cents.
export const dollarMark = '$';

// The total of a page as the guest reports it and the approval binds it: the amount with its
// currency's digits, a space and the ISO code, such as `8.00 EUR`, or the dollar mark, such as
// `8.00 $`. Null for an amount that is none.
export function buildMoneyTotal(amountText: string, currency: string): string | null {
  const digitsOf = currency === dollarMark ? 'USD' : currency;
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

export interface DeclaredMoney {
  readonly value: string;
  readonly currency: string;
}

// Whether a total and a declared amount are the same sum to the currency's smallest unit. A total
// in bare dollars matches any currency whose symbol is `$` by value, because the page proves the sum
// and the declaration names which dollar, whose digits may differ from the 2 the page total takes.
export function isSameMoney(total: string, declared: DeclaredMoney): boolean {
  const parsed = parseMoneyTotal(total);

  if (parsed === null) {
    return false;
  }

  const declaredAmount = parseMoneyAmount(declared.value, declared.currency);

  if (parsed.currency === dollarMark) {
    return (
      isDollarCurrency(declared.currency) &&
      declaredAmount !== null &&
      Number(parsed.amount) === Number(declaredAmount)
    );
  }

  return parsed.currency === declared.currency && parsed.amount === declaredAmount;
}

// The ISO codes that a bare `$` can stand for: a currency's own code when its symbol is another
const dollarCurrencies = Intl.supportedValuesOf('currency').filter((code) =>
  isDollarCurrency(code),
);

export function collectSameMarkCurrencies(currency: string): readonly string[] {
  return dollarCurrencies.includes(currency) ? dollarCurrencies : [currency];
}

function isDollarCurrency(currency: string): boolean {
  const format = new Intl.NumberFormat('en', {
    style: 'currency',
    currency,
    currencyDisplay: 'narrowSymbol',
  });

  return format.formatToParts(1).some((part) => part.type === 'currency' && part.value === '$');
}
