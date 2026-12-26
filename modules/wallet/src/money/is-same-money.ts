import type { CheckoutTotal } from '../types.ts';
import { isDollarCurrency } from './is-dollar-currency.ts';

interface DeclaredMoney {
  // a plain decimal with the currency's digits
  readonly amount: string;
  readonly currency: string;
}

// Whether the total on a page and a declared amount are the same sum. A total in bare dollars matches
// any dollar by value, because the page proves the sum and the call names which dollar, whose digits
// may differ from the 2 that the page's total takes.
export function isSameMoney(
  total: Pick<CheckoutTotal, 'amount' | 'currency'>,
  declared: DeclaredMoney,
): boolean {
  return total.currency === null
    ? isDollarCurrency(declared.currency) && Number(total.amount) === Number(declared.amount)
    : total.currency === declared.currency && total.amount === declared.amount;
}
