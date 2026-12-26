import { isDollarCurrency } from './is-dollar-currency.ts';

const DOLLARS = Intl.supportedValuesOf('currency').filter((code) => isDollarCurrency(code));

// The currencies that show as the same mark on a page: every dollar for a dollar, and for any other the
// currency alone.
export function collectSameMarkCurrencies(currency: string): readonly string[] {
  return DOLLARS.includes(currency) ? DOLLARS : [currency];
}
