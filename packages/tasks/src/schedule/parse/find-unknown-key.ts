export function findUnknownKey(
  value: Readonly<Record<string, unknown>>,
  known: readonly string[],
): string | null {
  return Object.keys(value).find((key) => !known.includes(key)) ?? null;
}
