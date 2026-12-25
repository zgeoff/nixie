const encoder = new TextEncoder();

// The bytes a text takes inside a JSON string, which is what a result spends on it.
export function countJSONBytes(text: string): number {
  return encoder.encode(JSON.stringify(text)).length - 2;
}
