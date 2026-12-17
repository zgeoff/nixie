// A required text field: present, not blank, and no longer than the limit. null otherwise.
export function pickTextField(
  input: Readonly<Record<string, unknown>>,
  name: string,
  maxLength: number,
): string | null {
  const value = input[name];

  return typeof value === 'string' && value.trim() !== '' && value.length <= maxLength
    ? value
    : null;
}
