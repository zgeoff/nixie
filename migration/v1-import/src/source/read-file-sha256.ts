// SHA-256 of a whole file as hex, read in chunks so a large database never sits in memory twice.
export async function readFileSHA256(path: string): Promise<string> {
  const hasher = new Bun.CryptoHasher('sha256');

  for await (const chunk of Bun.file(path).stream()) {
    hasher.update(chunk);
  }

  return hasher.digest('hex');
}
