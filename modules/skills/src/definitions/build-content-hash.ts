// A skill version keeps the SHA-256 of a header and one line per file in path order.
// Each line holds the path, size and SHA-256 of the file.
export function buildContentHash(files: ReadonlyMap<string, Uint8Array>): string {
  // The default sort compares UTF-16 code units, so the order never depends on the locale.
  const lines = [...files.keys()].toSorted().map((path) => {
    const bytes = files.get(path) ?? new Uint8Array();

    return `${path}\t${String(bytes.byteLength)}\t${buildSHA256(bytes)}\n`;
  });

  return buildSHA256(`nixie-definitions-v1\n${lines.join('')}`);
}

function buildSHA256(content: Uint8Array | string): string {
  return new Bun.CryptoHasher('sha256').update(content).digest('hex');
}
