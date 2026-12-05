// A figure in USD micros as the model reads it, such as 65.00 USD
export function formatUSD(micros: number): string {
  return `${(Math.round(micros / 10_000) / 100).toFixed(2)} USD`;
}

// An amount in micros of any currency, such as 8.00 EUR
export function formatAmount(micros: number, currency: string): string {
  return `${(Math.round(micros / 10_000) / 100).toFixed(2)} ${currency}`;
}
