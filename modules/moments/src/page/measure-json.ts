export function measureJSON(value: unknown): number {
  return Buffer.byteLength(JSON.stringify(value));
}
