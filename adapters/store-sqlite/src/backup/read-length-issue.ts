import { closeSync, fstatSync, openSync, readSync } from 'node:fs';
import { pickLengthIssue } from './pick-length-issue.ts';
import type { LengthIssue } from './pick-length-issue.ts';

const HEADER_BYTES = 100;

// Why the database file can't be whole, by its length and its header alone. It throws when the file
// can't be read.
export function readLengthIssue(path: string): LengthIssue | null {
  const file = openSync(path, 'r');

  try {
    const header = new Uint8Array(HEADER_BYTES);

    const readBytes = readSync(file, header, 0, HEADER_BYTES, 0);

    return pickLengthIssue(header.subarray(0, readBytes), fstatSync(file).size);
  } finally {
    closeSync(file);
  }
}
