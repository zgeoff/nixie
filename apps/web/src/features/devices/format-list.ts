const list = new Intl.ListFormat('en-GB', { style: 'long', type: 'conjunction' });

// Several names as one phrase, such as: Laptop, Porch and Shed
export function formatList(names: readonly string[]): string {
  return list.format(names);
}
