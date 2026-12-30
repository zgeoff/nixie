export function sortValues<Value>(
  values: readonly Value[],
  compare: (first: Value, second: Value) => number,
): Value[] {
  // oxlint-disable-next-line unicorn/no-array-sort -- Firefox 114 lacks Array.prototype.toSorted.
  return [...values].sort(compare);
}
