import type { Pointer } from 'bun:ffi';
import { FFIType, dlopen, read } from 'bun:ffi';
import { closeSync, fstatSync, openSync, statSync } from 'node:fs';

export interface SourceLock {
  readonly probeCurrent: () => boolean;
  readonly release: () => void;
}

const lockExclusive = 2;
const lockNonBlocking = 4;

// Takes the same lock v1's writer takes: an exclusive `flock` on the data directory itself. While
// the importer holds it, v1 cannot start on the source, and a running v1 makes this return null.
export function claimSourceLock(dataDir: string): SourceLock | null {
  const fd = openSync(dataDir, 'r');
  const libc = readLibc();

  if (libc.flock(fd, lockExclusive | lockNonBlocking) !== 0) {
    const errno = libc.readErrno();

    closeSync(fd);

    if (errno === libc.wouldBlock) {
      return null;
    }

    throw new Error(`flock on ${dataDir} failed with errno ${String(errno)}`);
  }

  const held = { open: true };

  // The kernel reuses a closed descriptor's number, so a second close could close a later lock.
  return {
    // Another import can remove an empty folder between our open and flock.
    probeCurrent: () => {
      const locked = fstatSync(fd, { bigint: true });
      const current = statSync(dataDir, { bigint: true, throwIfNoEntry: false });

      return current?.dev === locked.dev && current.ino === locked.ino;
    },
    release: () => {
      if (held.open) {
        held.open = false;

        closeSync(fd);
      }
    },
  };
}

interface Libc {
  readonly flock: (fd: number, operation: number) => number;
  readonly readErrno: () => number;
  readonly wouldBlock: number;
}

const libcCache: { libc: Libc | null } = { libc: null };

// Bun has no flock binding, so the lock calls libc's flock through FFI.
function readLibc(): Libc {
  libcCache.libc ??= loadLibc();

  return libcCache.libc;
}

function loadLibc(): Libc {
  if (process.platform === 'darwin') {
    const library = dlopen('libc.dylib', {
      flock: { args: [FFIType.i32, FFIType.i32], returns: FFIType.i32 },
      __error: { args: [], returns: FFIType.ptr },
    });

    return {
      flock: library.symbols.flock,
      // oxlint-disable-next-line no-underscore-dangle -- libc's own symbol name
      readErrno: () => readPointedInt(library.symbols.__error()),
      wouldBlock: 35,
    };
  }

  const library = dlopen('libc.so.6', {
    flock: { args: [FFIType.i32, FFIType.i32], returns: FFIType.i32 },
    __errno_location: { args: [], returns: FFIType.ptr },
  });

  return {
    flock: library.symbols.flock,
    // oxlint-disable-next-line no-underscore-dangle -- libc's own symbol name
    readErrno: () => readPointedInt(library.symbols.__errno_location()),
    wouldBlock: 11,
  };
}

function readPointedInt(pointer: Pointer | bigint | null): number {
  if (pointer === null || typeof pointer === 'bigint') {
    throw new Error('libc returned no usable errno location');
  }

  return read.i32(pointer, 0);
}
