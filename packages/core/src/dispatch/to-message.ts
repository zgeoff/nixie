// Turns any thrown value into text without throwing, so a failure path never fails itself.
export function toMessage(error: unknown): string {
  try {
    return error instanceof Error ? error.message : String(error);
  } catch {
    return 'a value that cannot be shown as text';
  }
}
