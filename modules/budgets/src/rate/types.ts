// A rate between two currencies with the day the source gave it, so a record can keep both
export interface DatedRate {
  // how many units of the `to` currency one unit of the `from` currency buys
  readonly rate: number;

  // the ISO date the source dates the rate with
  readonly date: string;
}

// The exchange rate between any two currencies, from the outside. The spend feature shows a rate
// beside its dollar figures, and the wallet converts a purchase into dollars with one.
export interface RateSource {
  // null when the source gives no rate for the pair
  readonly readRate: (from: string, to: string) => Promise<DatedRate | null>;
}
