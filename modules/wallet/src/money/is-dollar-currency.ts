// Whether a page that shows only $ can mean this currency.
export function isDollarCurrency(currency: string): boolean {
  const format = new Intl.NumberFormat('en', {
    style: 'currency',
    currency,
    currencyDisplay: 'narrowSymbol',
  });

  return format.formatToParts(1).some((part) => part.type === 'currency' && part.value === '$');
}
