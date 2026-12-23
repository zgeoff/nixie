import { execOutputLimitBytes } from '@heynixie/sandbox';
import type { FolderEntry } from './copy-computer-folder';

// The most bytes of members that one batch holds. The margin covers the archive's trailer and the
// padding of its last record, which tar adds up to 10 KiB of.
export const batchBytes = execOutputLimitBytes - 64 * 1024;

export interface CopyBatches {
  // the files and symlinks that one archive each carries
  readonly batches: readonly (readonly FolderEntry[])[];

  // the files too large for an archive, which move in pieces
  readonly large: readonly FolderEntry[];
}

// Groups the files and symlinks of a folder into archives whose output one exec can hold.
export function collectCopyBatches(entries: readonly FolderEntry[]): CopyBatches {
  const batches: FolderEntry[][] = [];
  const large: FolderEntry[] = [];
  let current: FolderEntry[] = [];
  let held = 0;

  for (const entry of entries.filter((candidate) => candidate.kind !== 'dir')) {
    const bytes = countMemberBytes(entry);

    if (bytes > batchBytes) {
      large.push(entry);
    } else {
      if (held + bytes > batchBytes) {
        batches.push(current);

        current = [];
        held = 0;
      }

      current.push(entry);

      held += bytes;
    }
  }

  if (current.length > 0) {
    batches.push(current);
  }

  return { batches, large };
}

const blockBytes = 512;

// The bytes one member takes in the archive: its header, its content in whole blocks, and an extra
// header with blocks for each name or link target that its header cannot hold.
function countMemberBytes(entry: FolderEntry): number {
  return (
    blockBytes +
    padToBlock(entry.bytes) +
    countLongNameBytes(entry.path) +
    countLongNameBytes(entry.target)
  );
}

function padToBlock(bytes: number): number {
  return Math.ceil(bytes / blockBytes) * blockBytes;
}

// the longest name or link target that a header of tar's GNU format holds
const headerNameBytes = 99;

function countLongNameBytes(name: string): number {
  // a listed name holds one byte in each character
  const bytes = name.length;

  // the long name's own blocks end with a NUL
  return bytes > headerNameBytes ? blockBytes + padToBlock(bytes + 1) : 0;
}
