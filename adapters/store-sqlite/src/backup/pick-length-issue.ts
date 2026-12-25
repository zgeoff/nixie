export interface LengthIssue {
  readonly kind: 'short' | 'long';
  readonly reason: string;
}

const MAGIC = new TextEncoder().encode('SQLite format 3\0');

const HEADER_BYTES = 100;

// SQLite's file format gives the largest page this number, because 65536 needs more than 2 bytes.
const LARGEST_PAGE_MARK = 1;
const LARGEST_PAGE_BYTES = 65_536;
const SMALLEST_PAGE_BYTES = 512;

const CUT_IN_PAGE: LengthIssue = {
  kind: 'short',
  reason: 'the file was cut short, in the middle of a page',
};

// Why a file of this length can't be the whole database that its first bytes describe, or null when
// it can. SQLite reads bytes that are missing from the last page as zeros, and its own check then
// finds nothing wrong. It gives null for a file that is no database, which SQLite itself refuses.
export function pickLengthIssue(header: Uint8Array, fileBytes: number): LengthIssue | null {
  if (!MAGIC.every((byte, index) => header[index] === byte)) {
    return null;
  }

  if (header.length < HEADER_BYTES) {
    return CUT_IN_PAGE;
  }

  const fields = new DataView(header.buffer, header.byteOffset, HEADER_BYTES);

  const sizeField = fields.getUint16(16);
  const pageBytes = sizeField === LARGEST_PAGE_MARK ? LARGEST_PAGE_BYTES : sizeField;

  if (pageBytes < SMALLEST_PAGE_BYTES) {
    return null;
  }

  const pages = fields.getUint32(28);

  // An old release of SQLite changes the file and leaves the page count as it was. The count holds
  // only when the change counter still has the value that it had when the count was written.
  if (pages === 0 || fields.getUint32(24) !== fields.getUint32(92)) {
    return fileBytes % pageBytes === 0 ? null : CUT_IN_PAGE;
  }

  const wholeBytes = pages * pageBytes;

  if (fileBytes === wholeBytes) {
    return null;
  }

  return fileBytes < wholeBytes
    ? {
        kind: 'short',
        reason: `the file was cut short, to ${String(fileBytes)} of its ${String(wholeBytes)} bytes`,
      }
    : {
        kind: 'long',
        reason: `the file has ${String(fileBytes)} bytes, and its header says ${String(wholeBytes)}`,
      };
}
