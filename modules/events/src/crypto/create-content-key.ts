const CONTENT_KEY_BYTES = 32;

// A fresh key for sealBytes. Keep it in a sealed payload, so erasing that event ends what it opens.
export function createContentKey(): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(CONTENT_KEY_BYTES));
}
