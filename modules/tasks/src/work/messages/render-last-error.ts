export function renderLastError(lastError: string | null): string {
  return lastError === null ? '' : ` The last error:\n${lastError}`;
}
