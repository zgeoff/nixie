// The feature that owns each operation, in the order of the operations. A reach for all that a feature
// brings names no operation, so it adds nothing.
export function collectFeatureNames(reach: readonly string[]): readonly string[] {
  return reach.flatMap((name) => {
    const dot = name.indexOf('.');

    return dot === -1 ? [] : [name.slice(0, dot)];
  });
}
