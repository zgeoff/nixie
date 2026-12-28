const CARRIAGE_RETURN = 13;
const LINE_FEED = 10;

// Normalize CRLF before hashing and leave a lone carriage return intact.
export function normalizeLineEndings(bytes: Uint8Array): Uint8Array {
  if (!bytes.includes(CARRIAGE_RETURN)) {
    return bytes;
  }

  return bytes.filter((byte, index) => byte !== CARRIAGE_RETURN || bytes[index + 1] !== LINE_FEED);
}
