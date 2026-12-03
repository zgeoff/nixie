export const stderrTailChars = 2000;

// The last characters of a guest's stderr, which is the part that names why the guest ended.
export function buildStderrTail(bytes: Uint8Array): string {
  const text = new TextDecoder().decode(bytes).trim();

  return text.slice(-stderrTailChars);
}
