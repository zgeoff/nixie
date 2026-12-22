// Throws unless the text has the pinned SHA-256. The hash also catches a compressed download that was
// cut short, which Bun's `fetch` reads as whole.
export function requirePinnedText(text: string, name: string, sha256: string): string {
  const hash = new Bun.CryptoHasher('sha256').update(text).digest('hex');

  if (hash !== sha256) {
    throw new Error(`${name} has SHA-256 ${hash}, not the pinned ${sha256}`);
  }

  return text;
}
