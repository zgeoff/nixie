// v1's hash of a definitions snapshot: SHA-256 over a header and one line per file, in path order,
// of its path, size and SHA-256, each file with CRLF turned back into LF, as a git checkout with
// core.autocrlf would otherwise change it.
export function buildV1ContentHash(files: ReadonlyMap<string, Uint8Array>): string {
  // The default sort compares UTF-16 code units, so the order never depends on the locale.
  const lines = [...files.keys()].toSorted().map((path) => {
    const bytes = normalizeLineEndings(files.get(path) ?? new Uint8Array());

    return `${path}\t${String(bytes.byteLength)}\t${buildSHA256(bytes)}\n`;
  });

  return buildSHA256(`nixie-definitions-v1\n${lines.join('')}`);
}

const CARRIAGE_RETURN = 13;
const LINE_FEED = 10;

function normalizeLineEndings(bytes: Uint8Array): Uint8Array {
  if (!bytes.includes(CARRIAGE_RETURN)) {
    return bytes;
  }

  return bytes.filter((byte, index) => byte !== CARRIAGE_RETURN || bytes[index + 1] !== LINE_FEED);
}

function buildSHA256(content: Uint8Array | string): string {
  return new Bun.CryptoHasher('sha256').update(content).digest('hex');
}
