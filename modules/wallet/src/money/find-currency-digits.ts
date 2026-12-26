// How many digits follow the decimal point in the currency's smallest unit, or null for a code that is
// no currency.
export function findCurrencyDigits(currency: string): number | null {
  if (!/^[A-Z]{3}$/u.test(currency)) {
    return null;
  }

  try {
    return (
      new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions()
        .maximumFractionDigits ?? null
    );
  } catch {
    return null;
  }
}
