// Gemini answers a key that it doesn't know with status 400 and this reason, and one that it took back
// or that may not use the model with 401 or 403.
export function isKeyRefused(status: number, text: string): boolean {
  return status === 401 || status === 403 || (status === 400 && text.includes('"API_KEY_INVALID"'));
}
