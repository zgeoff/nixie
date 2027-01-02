const MICROS_IN_DOLLAR = 1_000_000;

// Both tool and model costs come from whole microdollars. Recover those integers before adding
// so floating-point error never tips a total just below a cent or a rounding boundary.
export function buildTotalDollars(prices: readonly number[]): number {
  const micros = prices.reduce((sum, price) => sum + Math.round(price * MICROS_IN_DOLLAR), 0);

  return micros / MICROS_IN_DOLLAR;
}
