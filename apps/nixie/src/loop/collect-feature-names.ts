// The feature that owns each operation, in the order of the operations.
export function collectFeatureNames(operations: readonly string[]): readonly string[] {
  return operations.map((name) => name.slice(0, name.indexOf('.')));
}
