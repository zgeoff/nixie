export function isPriceMicros(price: number): boolean {
  return Number.isInteger(price) && price > 0;
}
