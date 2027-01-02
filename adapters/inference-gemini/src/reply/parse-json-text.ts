// The value of a JSON text, or null for any other text.
export function parseJSONText(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
