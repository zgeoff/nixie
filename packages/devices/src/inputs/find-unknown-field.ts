export function findUnknownField(
  input: Readonly<Record<string, unknown>>,
  names: readonly string[],
): string | undefined {
  return Object.keys(input).find((field) => !names.includes(field));
}
