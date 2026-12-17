const CARRIAGE_RETURN = 13;
const LINE_FEED = 10;

// A git checkout with core.autocrlf turns LF into CRLF, so the same commit hashes the same only after
// CRLF goes back to LF.
export function normalizeLineEndings(bytes: Uint8Array): Uint8Array {
  if (!bytes.includes(CARRIAGE_RETURN)) {
    return bytes;
  }

  return bytes.filter((byte, index) => byte !== CARRIAGE_RETURN || bytes[index + 1] !== LINE_FEED);
}
