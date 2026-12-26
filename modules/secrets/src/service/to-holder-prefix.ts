// The start of a ref that names its feature and type, as each holder is kept by.
export function toHolderPrefix(ref: string): string {
  return ref.slice(0, ref.lastIndexOf('/') + 1);
}
