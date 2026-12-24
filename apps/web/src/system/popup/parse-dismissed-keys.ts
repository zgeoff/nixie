// The dismissed cards in the stored text. Text that is missing or has another shape holds none.
export function parseDismissedKeys(text: string | null): ReadonlySet<string> {
  try {
    const value: unknown = JSON.parse(text ?? '[]');
    const keys = Array.isArray(value) ? value.filter((key) => typeof key === 'string') : [];

    return new Set(keys);
  } catch {
    return new Set();
  }
}
