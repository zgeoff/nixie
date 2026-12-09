// The size of a request's input is its UTF-8 bytes, which is what the model API receives. A
// string's length counts UTF-16 code units, and undercounts every character outside ASCII.
export function countInputBytes(serialized: string): number {
  return Buffer.byteLength(serialized, 'utf8');
}
