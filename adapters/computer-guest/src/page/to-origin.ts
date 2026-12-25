// The origin of an address, or the text `null` for one that has none, such as a blank page.
export function toOrigin(address: string): string {
  return URL.parse(address)?.origin ?? 'null';
}
