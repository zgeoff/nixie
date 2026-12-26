import { HOME_CURRENCY } from '../constants.ts';
import type { CheckoutView } from '../types.ts';

// Whether the page leaves open what the payment costs: it shows no total, or bare dollars that the
// call takes for another dollar than the US one, which could be worth less.
export function isTotalUnclear(view: Pick<CheckoutView, 'total'>, currency: string): boolean {
  return view.total === null || (view.total.currency === null && currency !== HOME_CURRENCY);
}
