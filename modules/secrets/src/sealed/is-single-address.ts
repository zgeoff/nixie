// Whether a range holds one address alone, such as 192.168.1.20/32.
export function isSingleAddress(range: string): boolean {
  return range.includes(':') ? range.endsWith('/128') : range.endsWith('/32');
}
