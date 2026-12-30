export function reverseValues<Value>(values: readonly Value[]): Value[] {
  // oxlint-disable-next-line unicorn/no-array-reverse -- Firefox 114 lacks Array.prototype.toReversed.
  return [...values].reverse();
}
