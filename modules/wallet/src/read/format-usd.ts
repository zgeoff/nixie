// A figure in USD micros as the model reads it, such as 65.00 USD
export function formatUSD(micros: number): string {
  return formatAmount(micros, 'USD');
}

// An amount in micros of any currency at the decimals that currency has, such as 8.00 EUR, 1.234
// KWD and 800 JPY
export function formatAmount(micros: number, currency: string): string {
  const decimals = pickDecimals(currency);
  const scale = 10 ** decimals;

  return `${(Math.round((micros * scale) / 1_000_000) / scale).toFixed(decimals)} ${currency}`;
}

// A code that no currency has takes 2 decimals, as most do.
function pickDecimals(currency: string): number {
  try {
    return (
      new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions()
        .maximumFractionDigits ?? 2
    );
  } catch {
    return 2;
  }
}
