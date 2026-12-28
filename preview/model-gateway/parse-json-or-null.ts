// The standalone image builds from this folder alone, so it cannot import workspace helpers.
export function parseJSONOrNull(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
