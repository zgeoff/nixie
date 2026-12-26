// The IDs of the dismissed cards in the stored text. Text that is missing or has another shape holds none.
export function parseDismissedIDs(text: string | null): ReadonlySet<string> {
  try {
    const value: unknown = JSON.parse(text ?? '[]');
    const ids = Array.isArray(value) ? value.filter((id) => typeof id === 'string') : [];

    return new Set(ids);
  } catch {
    return new Set();
  }
}
