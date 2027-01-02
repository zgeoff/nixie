interface DrawPrice {
  readonly dollars: number | null;
  readonly references: number;
  readonly included: number;
  readonly extra: number;
}

export function quoteDrawing(price: DrawPrice) {
  return price.dollars === null
    ? null
    : price.dollars + Math.max(0, price.references - price.included) * price.extra;
}
